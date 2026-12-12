/* Sidebar: Explorer (files, the cartridge's banks, the mounted disk, the tape in the datasette, program start, memory map), Blocks (a folder per type, with how many; filterable), Symbols (labels, hardware registers), Bookmarks, Scripts (the project's scripts), Pack.
 * The Explorer's sections are cards that fold up (closed when the app starts, the user's choice kept for the run), each with what it holds in a few words
 * beside its title. */
import { useMemo, useState, type KeyboardEvent } from 'react';
import { bootBank, cartModeName, chipAddress, chipTypeName, covertSummary, dlocSummary, crtBanks, crtBase, crtSourceName, crtTypeName, h2, h4, hwSymbol, ioSummary, kindInfo, reasmStartText, krillPackerName, overwritesSystemArea, parseVsf, pastEndText, startsFromMonitor, patchEnd, patchFileName, scriptEndText, scriptPatches, START_STUB, SYSTEM_AREA, type Addr, type AsmBookmark, type AnalysisResult, type Block, type BlockKind, type Crt, type D64File, type LoaderPart, type MusicPlayer, type PackingInfo, type Patch, type Project, type RenderResult, type ScriptCheck, type StartIo, type SymbolRef, tapeDirectory, tapeDirEntry, tapeScreen, type TapeFile, type UserScript, type JunkArea, shiftText, viewOffsetProblem, type ViewOffset } from '@mimir/core';
import { blockFolders, blockView, type BlockView } from '../lib/blockfolders';
import { Icon } from '../lib/icons';
import { parseGoto } from '../lib/goto';
import { nameNear, regsText, snapshotPc } from '../lib/overview';
import { bankAdr, cx, fmtBytes, groupOfKind, musicPlayTitle } from '../lib/util';
import type { MountedDisk, MountedTape } from '../lib/types';
import type { QuicksaveEntry, QuicksaveInfo } from '../../shared/ipc';
import { useUi, type Activity } from '../store/ui';
import { useC64Cart } from '../lib/c64cart';
import { useAssembler } from '../lib/assembler';
import { useScripts, type LibraryScript } from '../store/scripts';
import { BookmarksView, type BookmarkEditing } from './Bookmarks';
import { AsmBookmarksView, type AsmBookmarkEditing } from './AsmBookmarks';
import { C64Screen, screenItems } from './C64Screen';
import { DiskScreen } from './DiskScreen';
import { MediaSwitch } from './MediaSwitch';
import { MemoryStrip, type CanvasColors } from './Heatmap';
import { PackView, type PackViewProps } from './Pack';
import { LibraryView, type LibraryViewProps } from './LibraryView';
import { CodeLibView, type CodeLibViewProps } from './CodeLibView';
import { SideSection } from './SideSection';

/** The disks (or tapes) mounted together (spec 13.5r): their names in order, the one in drive 8 or the datasette, and
 *  one put in, the next, more added (a dialog), and the menu of one (put it in, take it out) */
export interface MediaSet {
  names: readonly string[]; at: number;
  onPut: (i: number) => void; onNext: () => void; onAdd: () => void; onMenu: (i: number, x: number, y: number) => void;
}

interface SidebarProps {
  view: Activity; A: AnalysisResult; R: RenderResult; project: Project; colors: CanvasColors; cursor: Addr | null;
  /** the Library view (spec 10.6) */
  library: LibraryViewProps;
  /** the macro and code libraries' view (spec 10.8) */
  codelib?: CodeLibViewProps;
  /** an Assembler project (spec 10.7): the Explorer shows the program its sources make (its file, the disk, the tape and
   *  the memory map), none of a re-assembly's; `main`: the main file chosen (null: the one Mimir finds). Null: another */
  asm?: { main: string | null; onShow: (a: Addr) => void } | null;
  /** an Assembler project's bookmarks, on lines of its sources (the Bookmarks view shows them instead) */
  asmBm?: {
    bookmarks: Record<string, AsmBookmark>; selected: string | null; onSelect: (id: string | null) => void;
    onGo: (id: string) => void; onAdd: () => void; onEdit: (id: string) => void; onDelete: (id: string) => void; editing: AsmBookmarkEditing | null;
  } | null;
  onNavigate: (a: Addr) => void; onDemo: () => void; onRemoveFile: (i: number) => void;
  /** a label picked in Symbols: the listing goes to it with the box of its references (else onNavigate) */
  onLabel?: (a: Addr) => void;
  /** add PRG files to the project (the File menu opens new ones) */
  onAdd: () => void;
  /** set the program start (null: back to the detected one) */
  onSetStart: (a: Addr | null) => void;
  /** what Mimir's C64 types at READY to have the KERNAL load the program's first file, when it starts itself as it
   *  loads from a disk or a tape mounted (LOAD"name",8,1, or LOAD for a tape; null or left out: the program is put in
   *  memory) */
  startLoad?: string | null;
  /** the mounted disk (the File menu mounts one), the one in drive 8 of the disks mounted (`disks`, spec 13.5r) */
  disk: MountedDisk | null; onEject: () => void; disks?: MediaSet;
  /** the tape in the datasette (the File menu inserts one), the one in of the tapes there (`tapes`) */
  tape: MountedTape | null; onEjectTape: () => void; tapes?: MediaSet;
  /** open a file from the tape (`add`: add it to the project), and the Tape tab (every block, the TapeTool script) */
  onOpenFromTape: (f: TapeFile, add: boolean) => void; onShowTape: () => void;
  /** a right-click on a file of the disk or the tape in the Explorer's list: the app's menu for it (Run a script on it…) */
  onDiskFileMenu?: (f: D64File, x: number, y: number) => void; onTapeFileMenu?: (f: TapeFile, x: number, y: number) => void;
  /** the disk's and the tape's files that are in the project: marked in their lists */
  diskOpen: ReadonlySet<D64File>; tapeOpen: ReadonlySet<TapeFile>;
  /** the project's cartridge, read (spec 13.9): a bank in the project is gone to with a click, one out of it added
   *  (`leave`: taken out) */
  cart: Crt | null; onOpenBank: (bank: number, leave?: boolean) => void;
  /** every bank in one source, `<name>.crt.asm` (13.9c), or a source per chip */
  onOneSource: (on: boolean) => void;
  /** where file `i` starts, in its bank (13.9b) */
  fileAddr: (i: number) => Addr;
  /** the bank of the cursor as 64 KB, for the memory strip (13.9b): its analysis, where it starts, the cursor in it */
  bankView: { A: AnalysisResult; base: Addr; cursor: Addr | null };
  /** open the Spindle script tab (a Spindle disk's load script) */
  onShowSpindle: () => void;
  /** open the Bitfire script tab (a Bitfire disk's files) */
  onShowBitfire: () => void;
  onShowBooze: () => void;
  /** open the Sparkle script tab (a Sparkle disk's bundles) */
  onShowSparkle: () => void;
  /** open the Krill script tab (a disk for Krill's loader: its files, cc1541's command line) */
  onShowKrill: () => void;
  /** open the Covert script tab (a disk for the Covert Bitops loader: its files, the calls, the tool's command file) */
  onShowCovert: () => void;
  /** open the DLoC script tab (a disk for DLoC's loader: its files in the order they load, the calls, c1541's command line) */
  onShowDloc: () => void;
  /** open the IFFL parts tab (a disk with an IFFL file: the parts a game loads from it) */
  onShowIffl: () => void;
  onShowPirateSlayer: () => void;
  onShowParaProtect: () => void;
  onShowDiskSpeed: () => void;
  /** per file: packed (or maybe packed), else null */
  packing: (PackingInfo | null)[];
  /** open a file from the mounted disk (`add`: add it to the project) */
  onOpenFromDisk: (f: D64File, add: boolean) => void;
  /** the bookmark whose note is shown in the Bookmarks view */
  bmSel: Addr | null; onBmSelect: (a: Addr | null) => void;
  onBmGo: (a: Addr) => void; onBmAdd: () => void; onBmEdit: (a: Addr) => void; onBmDelete: (a: Addr) => void;
  /** the bookmark editor at the top of the Bookmarks view */
  bmEditing: BookmarkEditing | null;
  /** the Pack view (Brokkr or Exomizer) */
  pack: PackViewProps;
  /** VICE's quicksave snapshot (Alt+F11 in VICE) */
  quicksave: QuicksaveProps;
  /** the user's patches (spec 10.2) */
  patches: PatchesProps;
  /** the bytes the user called junk (spec 11.7) */
  junk: JunkProps;
  /** the bytes the listing shows at another address (spec 10.4) */
  viewOffsets: ViewOffsetsProps;
  /** the user's scripts (spec 10.3) */
  scripts: ScriptsProps;
  /** play the music block that starts at `start` (the Blocks view's play button), in VICE or DeepSID as `musicPlayer`
   *  says (Settings → Toolchain) */
  onPlayMusic?: (start: Addr) => void;
  musicPlayer?: MusicPlayer;
  /** Shift+click on a block in the Blocks view: the block, selected, in its type's own view (lib/blockfolders
   *  `blockView`: graphics in Graphics, text and data in Memory, code in the listing) */
  onShowBlock?: (b: Block) => void;
}

interface ScriptsProps {
  list: readonly UserScript[];
  /** each script checked as the project has its code: whether it can run, and what is wrong */
  checks: ReadonlyMap<string, ScriptCheck>;
  /** the project's patches: a script's changes to the program are among them */
  patches: readonly Patch[];
  onNew: () => void;
  /** the script in the Scripts tab */
  onOpen: (id: string) => void;
  onRun: (id: string) => void;
  onRemove: (id: string) => void;
  /** a copy of a library script in the project */
  onAdd: (l: LibraryScript) => void;
  /** the scripting guide, in the Scripts tab */
  onGuide: () => void;
}

interface JunkProps {
  list: readonly JunkArea[];
  /** the listing where the area was (the bytes after it, or before it) */
  onGo: (j: JunkArea) => void;
  /** the area is loaded again: in the listing, the source and the output */
  onInclude: (j: JunkArea) => void;
  onIncludeAll: () => void;
  /** Mark range as junk…: a start and an end */
  onAdd: () => void;
}

interface ViewOffsetsProps {
  list: readonly ViewOffset[];
  /** those the listing shows (RenderResult.viewOffsets): the rest have lost their bytes (a file, junk, a relocated block) */
  shown: readonly ViewOffset[];
  /** the listing at the offset's bytes, selected */
  onGo: (o: ViewOffset) => void;
  /** the view offset dialog: show it elsewhere */
  onEdit: (o: ViewOffset) => void;
  /** show the bytes where they are loaded again */
  onRemove: (start: Addr) => void;
  onRemoveAll: () => void;
}

interface PatchesProps {
  list: readonly Patch[];
  onGo: (p: Patch) => void; onEdit: (p: Patch) => void; onSave: (p: Patch) => void; onRemove: (p: Patch) => void;
  /** switch it on (written over the bytes) or off (the original bytes back) */
  onSwitch: (p: Patch, on: boolean) => void;
}

interface QuicksaveProps {
  /** the newest quicksave and when it was saved, or where VICE writes one (null: unknown, outside the desktop app) */
  info: QuicksaveInfo | null;
  /** each new quicksave opens by itself */
  follow: boolean;
  onOpen: () => void; onFollow: (v: boolean) => void;
  /** the quicksaves the app keeps (the newest, and the favourites), the newest first: open one, name it, save it in a
   *  folder, make it a favourite (or one no more) */
  kept: QuicksaveEntry[];
  onOpenKept: (q: QuicksaveEntry) => void; onRenameKept: (q: QuicksaveEntry, name: string) => void; onSaveKept: (q: QuicksaveEntry) => void;
  onFavouriteKept: (q: QuicksaveEntry, on: boolean) => void;
}

export function Sidebar({ asm, asmBm, view, A, R, project, colors, cursor, onNavigate, onLabel, onAdd, onDemo, onRemoveFile, onSetStart, startLoad, disk, onEject, disks, tape, onEjectTape, tapes, onOpenFromTape, onShowTape, onDiskFileMenu, onTapeFileMenu, diskOpen, tapeOpen, cart, onOpenBank, onOneSource, fileAddr, bankView, onShowSpindle, onShowBitfire, onShowBooze, onShowSparkle, onShowKrill, onShowCovert, onShowDloc, onShowIffl, onShowPirateSlayer, onShowParaProtect, onShowDiskSpeed, onOpenFromDisk, packing, bmSel, onBmSelect, onBmGo, onBmAdd, onBmEdit, onBmDelete, bmEditing, pack, quicksave, patches, junk, viewOffsets, scripts, onPlayMusic, musicPlayer = 'vice', onShowBlock, library, codelib }: SidebarProps) {
  const [q, setQ] = useState('');
  const [symTab, setSymTab] = useState<'labels' | 'hw'>('labels');
  const sideOpen = useUi(s => s.sideOpen);
  if (view === 'explorer') {
    const segs = A.blocks.filter(b => b.end - b.start >= 48 || (b.type === 'code' && A.entryKind.get(b.start) && A.entryKind.get(b.start) !== 'sub'));
    // a cartridge's many chips are one row here; the Cartridge section lists its banks (13.9b)
    const chips = project.files.filter(f => f.chip != null).length, chipsShort = chips > 4;
    // the sections with nothing in them (spec 14.1, Tomma sektioner): a name each in one dimmed line at the foot, not a
    // card each; one opened from there (or opened when it was found) is a card in its place until it is folded up
    const empty = asm ? [] : [
      ...(!(quicksave.info?.found && quicksave.info.saved) && !quicksave.kept.length && !sideOpen.includes('quicksave')
        ? [{ id: 'quicksave', title: 'VICE quicksave', why: 'none yet: click to see how to make one in VICE (Alt+F11) and open it here' }] : []),
      ...(!A.loaders.length && !sideOpen.includes('loaders') ? [{ id: 'loaders', title: 'Loaders', why: 'none found: click to see why' }] : []),
    ];
    return (
      <div className="side-inner">
        <div className="side-title">Explorer</div>
        {asm ? <SideSection id="program" title="Program" summary={project.files.length ? `${fmtBytes(project.files[0].bytes.length)} at $${h4(project.files[0].load)}` : 'none yet'}>
          {project.files.map((f, i) => (
            <div key={f.id || i} className="file-row" onClick={() => asm.onShow(A.entry ?? f.load)} title="The program's start in the sources">
              <Icon name="code" size={14} />
              <div className="file-meta"><div className="file-name">{f.name}</div><div className="muted mono small">${h4(f.load)}–${h4(f.load + f.bytes.length - 1)} · {fmtBytes(f.bytes.length)}{A.entry != null ? ` · starts at $${h4(A.entry)}` : ''}</div></div>
            </div>
          ))}
          <p className="side-hint">{project.files.length
            ? <>What Mimir's own assembler makes of the sources{asm.main ? <> (<span className="mono">{asm.main}</span>)</> : null} as you type, as the build writes it: Graphics, Memory and the inspector show it with the sources' names, and a click on a block of the memory map shows its line in the sources.</>
            : 'No program yet: once the sources assemble in Mimir, what they make is here, in Graphics, Memory and the inspector.'}</p>
        </SideSection> : <SideSection id="files" title="Files" summary={`${project.files.length} file${project.files.length === 1 ? '' : 's'}`}
          actions={<>
            <button className="btn tiny ghost" onClick={onDemo} title="Load the showcase: a C64 intro with one block of every type and a guided tour (F2)">Demo</button>
            <button className="icon-btn" title="Add PRG to this project" aria-label="Add PRG to this project" onClick={onAdd}><Icon name="plus" size={14} /></button>
          </>}>
          {project.files.map((f, i) => (chipsShort && f.chip != null ? null :
            <div key={f.id || i} className="file-row" onClick={() => onNavigate(fileAddr(i))}>
              <Icon name="doc" size={14} />
              <div className="file-meta"><div className="file-name">{f.name}</div><div className="muted mono small">${h4(f.load)}–${h4(f.load + f.bytes.length - 1)} · {fmtBytes(f.bytes.length)}</div></div>
              {packing[i] && <span className="pill pack" title={`${packing[i]!.verdict === 'packed' ? 'Packed' : 'Maybe packed'}${packing[i]!.signature ? ` (${packing[i]!.signature})` : ''}:\n${packing[i]!.reasons.join('\n')}`}>{packing[i]!.verdict === 'packed' ? 'packed' : 'packed?'}</span>}
              {project.files.length > 1 && <button className="icon-btn" title={`Remove ${f.name}`} aria-label={`Remove ${f.name}`} onClick={e => { e.stopPropagation(); onRemoveFile(i); }}><Icon name="x" size={13} /></button>}
            </div>
          ))}
          {chipsShort && <div className="file-row" onClick={() => onNavigate(fileAddr(project.files.findIndex(f => f.chip != null)))}>
            <Icon name="chip" size={14} />
            <div className="file-meta"><div className="file-name">{chips} chips of {project.cart?.name}</div><div className="muted small">every bank in the listing, one after the other: the Cartridge section lists them</div></div>
          </div>}
          <div className="side-actions">
            <button className="btn small" onClick={onAdd} title="Add one or more .prg files to this project, beside the ones in it"><Icon name="plus" size={13} />Add PRG file…</button>
          </div>
          <p className="side-hint">The File menu opens a new program, a cartridge, a snapshot, a D64 or a TAP. Dropped on the window with Shift, files are added.</p>
        </SideSection>}
        {!asm && cart && project.cart && <CartridgeSection crt={cart} name={project.cart.name} project={project} onOpenBank={onOpenBank} onOneSource={onOneSource} />}
        {disk && <DiskSection disk={disk} set={disks} open={diskOpen} onEject={onEject} onOpenFromDisk={onOpenFromDisk} onFileMenu={onDiskFileMenu} onShowSpindle={onShowSpindle} onShowBitfire={onShowBitfire} onShowBooze={onShowBooze} onShowSparkle={onShowSparkle} onShowKrill={onShowKrill} onShowCovert={onShowCovert} onShowDloc={onShowDloc} onShowIffl={onShowIffl} onShowPirateSlayer={onShowPirateSlayer} onShowParaProtect={onShowParaProtect} onShowDiskSpeed={onShowDiskSpeed} />}
        {tape && <TapeSection tape={tape} set={tapes} open={tapeOpen} onEject={onEjectTape} onOpenFromTape={onOpenFromTape} onShowTape={onShowTape} onFileMenu={onTapeFileMenu} />}
        {!asm && <>
          {!empty.some(e => e.id === 'quicksave') && <QuicksaveSection {...quicksave} />}
          {patches.list.length > 0 && <PatchesSection {...patches} />}
          {junk.list.length > 0 && <JunkSection {...junk} A={A} project={project} fileAddr={fileAddr} />}
          {viewOffsets.list.length > 0 && <ViewOffsetsSection {...viewOffsets} A={A} R={R} />}
          {!empty.some(e => e.id === 'loaders') && <LoadersSection A={A} packed={packing.some(p => p?.verdict === 'packed')} onNavigate={onNavigate} />}
          <ProgramStart A={A} R={R} project={project} onNavigate={onNavigate} onSetStart={onSetStart} startLoad={startLoad} />
        </>}
        <SideSection id="map" title="Memory map" summary={`${segs.length} block${segs.length === 1 ? '' : 's'}`}>
          <div className="mmap">
            <MemoryStrip A={bankView.A} colors={colors} cursor={bankView.cursor} onNavigate={a => onNavigate(bankView.base + a)} />
            <div className="seg-list">
              {segs.map(b => { const l = R.labels.get(b.start); return (
                <button key={b.id} className={cx('seg-row', cursor != null && cursor >= b.start && cursor < b.end && 'on')} onClick={() => onNavigate(b.start)}>
                  <i style={{ background: `var(--g-${groupOfKind(b.type)})` }} /><span className="mono">{bankAdr(A, b.start)}</span><span className="seg-name">{l ? l.name : kindInfo(b.type).label}</span>
                </button>); })}
            </div>
          </div>
        </SideSection>
        <EmptySections items={empty} />
      </div>
    );
  }
  if (view === 'bookmarks' && asmBm) return <AsmBookmarksView {...asmBm} />;
  if (view === 'bookmarks') return <BookmarksView A={A} editing={bmEditing} bookmarks={project.bookmarks} R={R} cursor={cursor} selected={bmSel} onSelect={onBmSelect} onGo={onBmGo} onAdd={onBmAdd} onEdit={onBmEdit} onDelete={onBmDelete} />;
  if (view === 'scripts') return <ScriptsSideView {...scripts} />;
  if (view === 'pack') return <PackView {...pack} />;
  if (view === 'library') return <LibraryView {...library} />;
  if (view === 'codelib' && codelib) return <CodeLibView {...codelib} />;
  if (view === 'blocks') return <BlocksView A={A} R={R} cursor={cursor} q={q} setQ={setQ} onNavigate={onNavigate} onPlayMusic={onPlayMusic} musicPlayer={musicPlayer} onShowBlock={onShowBlock} />;
  // symbols
  const ql = q.toLowerCase();
  const labels = [...R.labels.entries()].filter(([, l]) => !ql || l.name.toLowerCase().includes(ql)).sort((x, y) => x[0] - y[0]);
  const hwUse = new Map<string, { sym: SymbolRef; n: number; addr: Addr }>();
  for (const [to, l] of A.xrefs) { const hs = (A.owner[to] < 0 || (to >= 0xd000 && to < 0xe000)) ? hwSymbol(to) : null; if (hs) { const k = hs.sym.name; const e = hwUse.get(k) || { sym: hs.sym, n: 0, addr: to }; e.n += l.length; hwUse.set(k, e); } }
  const hw = [...hwUse.values()].filter(e => !ql || e.sym.name.toLowerCase().includes(ql)).sort((x, y) => y.n - x.n);
  return (
    <div className="side-inner">
      <div className="side-title">Symbols</div>
      <div className="seg wide" role="tablist">{([['labels', `Labels ${R.labels.size}`], ['hw', `Hardware ${hwUse.size}`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={symTab === k} className={cx(symTab === k && 'on')} onClick={() => setSymTab(k)}>{l}</button>)}</div>
      <div className="side-search"><Icon name="search" size={14} /><label htmlFor="sym-q" className="sr-only">Filter symbols</label><input id="sym-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Filter symbols" /></div>
      <div className="blk-list">
        {symTab === 'labels' ? labels.map(([a, l]) => (
          <button key={a} className={cx('sym-row', cursor === a && 'on')} title="Go to it, with who references it beside it" onClick={() => (onLabel ?? onNavigate)(a)}>
            <span className={cx('mono sym-name', l.user && 'user')}>{l.name}</span><span className="muted mono small">{bankAdr(A, a)}</span><span className="sym-refs">{(A.xrefs.get(a) || []).length}</span>
          </button>)) : hw.map(e => (
          <div key={e.sym.name} className="sym-row static" title={e.sym.desc}>
            <span className="mono sym-name syn-hw">{e.sym.name}</span><span className="muted small">{e.sym.cat}</span><span className="sym-refs">{e.n}</span>
          </div>))}
      </div>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const GFX_AS = { sprites: 'sprites', chars: 'characters', bitmap: 'a bitmap', screens: 'a screen' } as const;
const MEM_AS = { m: 'hex and text (m)', i: 'PETSCII text (i)', ii: 'screen codes (ii)' } as const;
/** where Shift+click on a block shows it (a row's tip) */
const showsIn = (v: BlockView) => (v.tab === 'gfx' ? `show it in Graphics, drawn as ${GFX_AS[v.kind]}`
  : v.tab === 'mem' ? `show it in Memory as ${MEM_AS[v.mode]}${v.lower ? ', lower case' : ''}` : 'select it in the listing');

/**
 * The Blocks view: a folder for each type of block, with how many blocks of it there are. A click on a folder opens it
 * or folds it up (closed when the app starts, the user's choice kept for the run), on a block goes to it; the folder
 * with the block at the cursor is marked while it is closed. While the filter has text, only the folders with blocks it
 * keeps are there, open (one folded up stays so until the text changes), with how many of their blocks it keeps.
 * A music block has a play button at the end of its row: it plays the block in VICE or DeepSID, as Settings → Toolchain
 * says, without moving the cursor. Shift+click on a block shows it, selected, in its type's own view (`blockView`):
 * a bitmap in Graphics as a bitmap, a text in Memory as PETSCII or screen codes, and so on; each row's tip says where.
 */
function BlocksView({ A, R, cursor, q, setQ, onNavigate, onPlayMusic, musicPlayer = 'vice', onShowBlock }: Pick<SidebarProps, 'A' | 'R' | 'cursor' | 'onNavigate' | 'onPlayMusic' | 'musicPlayer' | 'onShowBlock'> & { q: string; setQ: (q: string) => void }) {
  const playerName = musicPlayer === 'deepsid' ? 'DeepSID' : 'VICE';
  const opened = useUi(s => s.blkOpen), setUi = useUi(s => s.set);
  const ql = q.trim().toLowerCase();
  // the folders folded up while the filter has this text
  const [shut, setShut] = useState<{ q: string; kinds: BlockKind[] }>({ q: '', kinds: [] });
  const folders = useMemo(() => blockFolders(A.blocks, b => {
    if (!ql) return true;
    const l = R.labels.get(b.start);
    return !!l?.name.toLowerCase().includes(ql) || kindInfo(b.type).label.toLowerCase().includes(ql) || h4(b.start).includes(ql);
  }), [A.blocks, R.labels, ql]);
  const shown = ql ? folders.filter(f => f.blocks.length) : folders;
  const shutNow = shut.q === ql ? shut.kinds : [];
  const isOpen = (k: BlockKind) => (ql ? !shutNow.includes(k) : opened.includes(k));
  const toggle = (k: BlockKind) => {
    if (ql) { setShut({ q: ql, kinds: isOpen(k) ? [...shutNow, k] : shutNow.filter(x => x !== k) }); return; }
    const now = useUi.getState().blkOpen;
    setUi({ blkOpen: now.includes(k) ? now.filter(x => x !== k) : [...now, k] });
  };
  const allOpen = shown.length > 0 && shown.every(f => isOpen(f.kind));
  const setAll = (open: boolean) => {
    if (ql) setShut({ q: ql, kinds: open ? [] : shown.map(f => f.kind) });
    else setUi({ blkOpen: open ? shown.map(f => f.kind) : [] });
  };
  const at = cursor == null ? undefined : A.blocks.find(b => cursor >= b.start && cursor < b.end);
  return (
    <div className="side-inner">
      <div className="side-title">Blocks <span className="muted">{A.blocks.length}</span><span className="grow" />
        {shown.length > 1 && <button className="icon-btn" title={allOpen ? 'Fold every folder up' : 'Open every folder'} aria-label={allOpen ? 'Fold every block folder up' : 'Open every block folder'} onClick={() => setAll(!allOpen)}>
          <Icon name={allOpen ? 'up' : 'down'} size={14} /></button>}
      </div>
      <div className="side-search"><Icon name="search" size={14} /><label htmlFor="blk-q" className="sr-only">Filter blocks</label><input id="blk-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Filter by name, type or address" /></div>
      <div className="blk-list" role="list" aria-label="Block types">
        {shown.map(f => {
          const open = isOpen(f.kind), here = at?.type === f.kind;
          const count = ql ? `${f.blocks.length} of ${plural(f.total, `${f.label} block`)} match the filter` : plural(f.total, `${f.label} block`);
          return (
            <div key={f.kind} role="listitem" className={cx('blk-folder', open && 'open')}>
              <button className={cx('blk-folder-head', here && !open && 'here')} aria-expanded={open} title={`${open ? 'Fold up' : 'Open'} ${f.label}: ${count}${here ? '\nThe block at the cursor is in it' : ''}`} onClick={() => toggle(f.kind)}>
                <Icon name="down" size={12} className="blk-folder-arrow" />
                <span className="blk-folder-icon" style={{ color: `var(--g-${f.group})` }}><Icon name="folder" size={15} /></span>
                <span className="blk-folder-name">{f.label}</span>
                <span className="blk-folder-n">{ql ? `${f.blocks.length}/${f.total}` : f.total}</span>
              </button>
              {open && <div className="blk-folder-body" role="group" aria-label={`${f.label} blocks`}>
                {f.blocks.map(b => {
                  const l = R.labels.get(b.start);
                  const row = (
                    <button key={b.id} className={cx('blk-row', at === b && 'on')} title={onShowBlock ? `Go to it in the listing.\nShift+click: ${showsIn(blockView(b))}` : undefined}
                      onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }}
                      onClick={e => { if (e.shiftKey && onShowBlock) onShowBlock(b); else onNavigate(b.start); }}>
                      <span className="blk-main"><span className="blk-name">{l ? l.name : f.label}</span><span className="muted mono small">{bankAdr(A, b.start)} · {b.end - b.start} B</span></span>
                      {b.user && <span className="blk-type" title="Its type is set by you"><Icon name="pencil" size={11} /></span>}
                    </button>);
                  if (b.type !== 'music' || !onPlayMusic) return row;
                  const name = l?.name ?? `music_${h4(b.start)}`;
                  // a sample player (5.8b): its init starts the interrupt that plays, and its samples go with it
                  const digi = A.music.find(m => m.start === b.start)?.digi;
                  return (
                    <div key={b.id} className={cx('blk-row-play', at === b && 'on')}>
                      {row}
                      <button className="icon-btn blk-play" aria-label={`Play ${name} in ${playerName}`} onClick={() => onPlayMusic(b.start)}
                        title={musicPlayTitle(name, musicPlayer, digi, !b.props.play)}>
                        <Icon name="play" size={12} /></button>
                    </div>); })}
              </div>}
            </div>
          );
        })}
        {!shown.length && <p className="side-hint">{ql ? `No block matches "${q.trim()}".` : 'No blocks.'}</p>}
      </div>
    </div>
  );
}

/** when a quicksave was saved: the time today, else the date and time */
const savedText = (ms: number) => {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? `today ${d.toLocaleTimeString()}` : d.toLocaleString();
};

type KeptProps = Pick<QuicksaveProps, 'onOpenKept' | 'onRenameKept' | 'onSaveKept' | 'onFavouriteKept'>;

/** The quicksaves the app keeps: the favourites, then the newest others. A click on a name opens one, the star makes it
 *  a favourite (or one no more), the pencil names it (Enter keeps the name, Esc does not), the arrow saves it to a
 *  folder. */
function KeptQuicksaves({ kept, ...on }: KeptProps & { kept: QuicksaveEntry[] }) {
  const favourites = kept.filter(q => q.favourite), newest = kept.filter(q => !q.favourite);
  return (
    <>
      {favourites.length > 0 && (
        <div className="qs-kept">
          <div className="qs-kept-head small muted"><Icon name="star" size={12} className="qs-fav-head" />Favourites, always kept</div>
          <QuicksaveRows label="Favourite VICE quicksaves" list={favourites} {...on} />
        </div>
      )}
      {newest.length > 0 && (
        <div className="qs-kept">
          <div className="qs-kept-head small muted">The newest {newest.length === 1 ? 'quicksave' : `${newest.length} quicksaves`}, kept here</div>
          <QuicksaveRows label="Kept VICE quicksaves" list={newest} {...on} />
          <p className="side-hint">The newest 5 stay here; an older one goes when VICE saves a new one, unless it is a favourite (the star) or you have saved it.</p>
        </div>
      )}
    </>
  );
}

function QuicksaveRows({ label, list, onOpenKept, onRenameKept, onSaveKept, onFavouriteKept }: KeptProps & { label: string; list: QuicksaveEntry[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const done = (q: QuicksaveEntry, keep: boolean) => { if (keep) onRenameKept(q, name); setEditing(null); };
  return (
    <div role="list" aria-label={label}>
      {list.map(q => (
        <div key={q.id} role="listitem" className="qs-row">
          {editing === q.id
            ? <input className="qs-name-edit" aria-label={`Name of the quicksave ${q.name}`} value={name} autoFocus maxLength={80} spellCheck={false}
                onFocus={e => e.currentTarget.select()} onChange={e => setName(e.target.value)} onBlur={() => done(q, true)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done(q, true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(q, false); } }} />
            : <button className="qs-name" title={`Open "${q.name}" as a new project (Ctrl+Z goes back to this one)\nSaved by VICE ${savedText(q.saved)}`} onClick={() => onOpenKept(q)}>
                <span className="qs-name-text">{q.name}</span><span className="muted small">{savedText(q.saved)}</span></button>}
          <button className={cx('icon-btn qs-fav', q.favourite && 'on')} aria-pressed={!!q.favourite}
            title={q.favourite ? 'A favourite: it stays when VICE saves new ones. Click to take the star off' : 'Make it a favourite: it stays when VICE saves new ones'}
            aria-label={q.favourite ? `Remove the quicksave ${q.name} from the favourites` : `Add the quicksave ${q.name} to the favourites`}
            onClick={() => onFavouriteKept(q, !q.favourite)}><Icon name="star" size={13} /></button>
          <button className="icon-btn" title="Name it" aria-label={`Rename the quicksave ${q.name}`} onClick={() => { setName(q.name); setEditing(q.id); }}><Icon name="pencil" size={13} /></button>
          <button className="icon-btn" title="Save it in a folder of your own (a .vsf named as it is)" aria-label={`Save the quicksave ${q.name}`} onClick={() => onSaveKept(q)}><Icon name="download" size={13} /></button>
        </div>
      ))}
    </div>
  );
}

/** The Explorer's sections that hold nothing (spec 14.1, Tomma sektioner), as one dimmed line of their names at its
 *  foot: a click on a name opens that section, which is a card in its place again until it is folded up. */
function EmptySections({ items }: { items: { id: string; title: string; why: string }[] }) {
  const setUi = useUi(s => s.set);
  if (!items.length) return null;
  return (
    <div className="side-empty" role="group" aria-label="Sections with nothing in them">
      <span>Nothing in</span>{' '}
      {items.map((it, i) => <span key={it.id}>{i > 0 && <span aria-hidden="true"> · </span>}
        <button type="button" className="side-empty-name" title={`${it.title}: ${it.why}`} onClick={() => setUi({ sideOpen: [...useUi.getState().sideOpen, it.id] })}>{it.title}</button></span>)}
    </div>
  );
}

/** VICE's quicksave snapshot: how to make one in VICE, the newest one, opening it, and opening each new one by itself. */
function QuicksaveSection({ info, follow, onOpen, onFollow, ...kept }: QuicksaveProps) {
  const file = info?.path.split(/[\\/]/).pop() || 'C64SC.vsf';
  const time = info?.found && info.saved ? new Date(info.saved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <SideSection id="quicksave" title="VICE quicksave" className="qs-sec" summary={time ?? 'none yet'}>
      <p className="side-hint qs-how">In VICE press <kbd>Alt</kbd>+<kbd>F11</kbd> (Snapshot → Quicksave snapshot): the snapshot {follow ? 'opens here by itself' : 'opens here with F9'}, analysed like a PRG.</p>
      <div className="qs-status small" role="status" aria-label="Latest VICE quicksave">
        {info?.found && info.saved
          ? <><Icon name="ok" size={13} className="qs-ok" /><span>Latest: <b>{savedText(info.saved)}</b> <span className="muted mono" title={info.path}>{file}</span></span></>
          : <><Icon name="info" size={13} /><span className="muted">None yet. VICE writes it as <span className="mono" title={info?.path}>{file}</span> in its settings folder.</span></>}
      </div>
      <button className="btn small qs-open" disabled={!!info && !info.found} onClick={onOpen} title="Open the newest quicksave as a new project (Ctrl+Z goes back to this one)"><Icon name="download" size={13} />Open the latest quicksave <kbd>F9</kbd></button>
      <label className="check small" title="When VICE writes a new quicksave (Alt+F11), it opens here. Ctrl+Z goes back to the project you had.">
        <input type="checkbox" aria-label="Open each new VICE quicksave" checked={follow} onChange={e => onFollow(e.target.checked)} />
        <span>Open new quicksaves automatically</span>
      </label>
      {kept.kept.length > 0 && <KeptQuicksaves {...kept} />}
    </SideSection>
  );
}

/** The Scripts view (its own button in the activity bar): the project's scripts (spec 10.3). Each runs from here (its
 *  changes go into the program), opens in the Scripts tab or is deleted; + makes a new one, and the library's can be
 *  added. */
function ScriptsSideView({ list, checks, patches, onNew, onOpen, onRun, onRemove, onAdd, onGuide }: ScriptsProps) {
  // (new scripts are written in the project's assembler's language)
  const langName = useAssembler() === '64tass' ? '64tass' : 'Kick Assembler';
  const running = useScripts(s => s.running), runs = useScripts(s => s.runs), library = useScripts(s => s.library);
  const status = (sc: UserScript): { text: string; bad?: boolean } => {
    if (running === sc.id) return { text: 'running…' };
    const c = checks.get(sc.id), e = c?.problems.find(p => p.level === 'error');
    if (c && !c.ok) return { text: `${e?.line ? `Line ${e.line}: ` : ''}${e?.msg ?? 'does not check out'}`, bad: true };
    const kept = runs[sc.id];
    // a run in safe mode: what it would change (nothing went into the program)
    if (kept?.safe) {
      const on = (kept.would ?? []).filter(p => !p.off), n = on.reduce((k, p) => k + p.bytes.length, 0);
      const head = sc.safe ? 'safe mode' : 'ran in safe mode';
      return { text: n ? `${head}: ${n} byte${n === 1 ? '' : 's'} would change` : `${head}: it would change none of the program's bytes` };
    }
    const mine = scriptPatches(patches, sc.id).filter(p => !p.off), bytes = mine.reduce((n, p) => n + p.bytes.length, 0);
    if (mine.length) return { text: `${bytes} byte${bytes === 1 ? '' : 's'} changed in the program${sc.safe ? ' · safe mode' : ''}` };
    if (kept) return { text: 'ran: it changed none of the program\'s bytes' };
    return { text: sc.safe ? 'safe mode · ready to run' : 'ready to run' };
  };
  return (
    <section className="side-inner scripts-side" aria-label="Scripts">
      <div className="side-title">Scripts <span className="muted">{list.length}</span><span className="grow" />
        <button className="icon-btn" title="The scripting guide: what scripts are, how a run works, the API a JavaScript or Python script has and how to share scripts (it opens beside the code in the Scripts tab; Shift+F1)" aria-label="Scripting guide" onClick={onGuide}><Icon name="guide" size={14} /></button>
        <button className="icon-btn" title={`New script: ${langName} code that runs in Mimir (it opens in the Scripts tab)`} aria-label="New script" onClick={onNew}><Icon name="plus" size={14} /></button></div>
      <div className="scripts-side-body">
        {!list.length && <p className="side-hint">A script is {langName} code that runs here in Mimir on the program's bytes: what it changes goes into the program and the source, its own code does not. + makes one.</p>}
        <div role="list" aria-label="Scripts in the project">
          {list.map(sc => {
            const st = status(sc), ok = !!checks.get(sc.id)?.ok, changed = scriptPatches(patches, sc.id).length > 0;
            return (
              <div key={sc.id} role="listitem" className={cx('file-row script-row', running === sc.id && 'running')} onClick={() => onOpen(sc.id)}
                title={`Open "${sc.name}" in the Scripts tab${sc.safe ? '\nSafe mode: its runs write nothing into the program or its .asm' : ''}${runs[sc.id] ? `\nLast run: ${scriptEndText(runs[sc.id].run)}` : ''}`}>
                <Icon name="script" size={14} />
                <div className="file-meta"><div className="file-name">{sc.name}{sc.safe && <Icon name="shield" size={12} className="scr-safe-ico" />}</div><div className={cx('small', st.bad ? 'script-bad' : 'muted')}>{st.text}</div></div>
                <button className="icon-btn" aria-label={`Run ${sc.name}`} disabled={!ok || !!running}
                  title={!ok ? 'It does not check out: open it to fix it' : running ? 'A script is running' : sc.safe ? 'Run it in safe mode: nothing goes into the program; the row says what it would change' : 'Run it: what it changes in the program\'s bytes goes into the program'}
                  onClick={e => { e.stopPropagation(); onRun(sc.id); }}><Icon name="play" size={13} /></button>
                <button className="icon-btn" aria-label={`Delete ${sc.name}`} title={`Delete the script${changed ? ', and take what it changed out of the program' : ''} (Ctrl+Z brings it back)`}
                  onClick={e => { e.stopPropagation(); onRemove(sc.id); }}><Icon name="x" size={13} /></button>
              </div>
            );
          })}
        </div>
        {library.length > 0 && <>
          <div className="side-sub">From the library</div>
          <div className="script-lib" role="list" aria-label="Library scripts to add">
            {library.map(l => <button key={l.name} role="listitem" className="btn tiny ghost" title={`Add a copy of "${l.name}" to the project`} onClick={() => onAdd(l)}><Icon name="plus" size={12} />{l.name}</button>)}
          </div>
        </>}
        <div className="side-actions">
          <button className="btn small" onClick={onNew}><Icon name="plus" size={13} />New script</button>
        </div>
      </div>
    </section>
  );
}

/** The patches by address, each with a switch: a click goes to one (and selects what it wrote); edit, save as PRG,
 *  remove. */
function PatchesSection({ list, onGo, onEdit, onSave, onRemove, onSwitch }: PatchesProps) {
  const sorted = [...list].sort((x, y) => x.start - y.start);
  const on = list.filter(p => !p.off).length;
  return (
    <SideSection id="patches" title="Patches" summary={on === list.length ? `${list.length} on` : `${on} of ${list.length} on`}>
      <div role="list" aria-label="Patches">
        {sorted.map(p => (
          <div key={p.id} role="listitem" className={cx('file-row patch-row', p.off && 'off')} onClick={() => onGo(p)}
            title={`Go to the patch "${p.name}": $${h4(p.start)}–$${h4(patchEnd(p) - 1)}, ${p.bytes.length} bytes${p.over && patchEnd(p) > p.end ? `, ${patchEnd(p) - p.end} past the range` : ''}${p.off ? ' (off)' : ''}\n\n${p.source.length > 400 ? p.source.slice(0, 400) + '…' : p.source}`}>
            <input type="checkbox" role="switch" className="switch" checked={!p.off} aria-label={`Patch ${p.name} on`}
              title={p.off ? 'Off: the original bytes are there. Switch it on' : 'On: written over the original bytes. Switch it off'}
              onClick={e => e.stopPropagation()} onChange={e => onSwitch(p, e.target.checked)} />
            <div className="file-meta"><div className="file-name">{p.name}</div><div className="muted mono small">${h4(p.start)}–${h4(patchEnd(p) - 1)}{p.script ? ' · script' : ''}</div></div>
            <button className="icon-btn" title={`Edit the patch "${p.name}" (P)`} aria-label={`Edit patch ${p.name}`} onClick={e => { e.stopPropagation(); onEdit(p); }}><Icon name="pencil" size={13} /></button>
            <button className="icon-btn" title={`Save as ${patchFileName(p.name)}, loading at $${h4(p.start)}`} aria-label={`Save patch ${p.name} as PRG`} onClick={e => { e.stopPropagation(); onSave(p); }}><Icon name="download" size={13} /></button>
            <button className="icon-btn" title={`Remove the patch${p.off ? '' : `: $${h4(p.start)}–$${h4(patchEnd(p) - 1)} gets its original bytes back`}`} aria-label={`Remove patch ${p.name}`} onClick={e => { e.stopPropagation(); onRemove(p); }}><Icon name="x" size={13} /></button>
          </div>
        ))}
      </div>
      <p className="side-hint">On: written over the loaded bytes. Off: the original bytes are back. The export writes each one's source to patches/ (.asm).</p>
    </SideSection>
  );
}

/** How many of a junk area's bytes its row shows, and its tooltip. */
const JUNK_ROW_BYTES = 8, JUNK_TIP_BYTES = 64;

/**
 * The junk areas (spec 11.7) by address: how big each is and the bytes it holds (as the files have them: the listing
 * does not), a click goes to where it was, and Include again puts it back in the listing, the source and the output.
 * Only here, in the editor: the exported source has nothing of them.
 */
function JunkSection({ list, onGo, onInclude, onIncludeAll, onAdd, A, project, fileAddr }: JunkProps & { A: AnalysisResult; project: Project; fileAddr: (i: number) => Addr }) {
  const total = list.reduce((n, j) => n + j.end - j.start, 0);
  /** the first `n` bytes of `j` as the files have them (a later file wins, as when they load) */
  const bytesOf = (j: JunkArea, n: number): number[] => {
    const out: number[] = [];
    for (let a = j.start; a < Math.min(j.end, j.start + n); a++) {
      for (let i = project.files.length - 1; i >= 0; i--) {
        const f = project.files[i], s = fileAddr(i);
        if (a >= s && a < s + f.bytes.length) { out.push(f.bytes[a - s]); break; }
      }
    }
    return out;
  };
  const hex = (bs: number[]) => bs.map(h2).join(' ');
  return (
    <SideSection id="junk" title="Junk" summary={`${list.length} area${list.length === 1 ? '' : 's'} · ${fmtBytes(total)}`}
      actions={<>
        <button className="icon-btn" title="Mark a range as junk: a start and an end address" aria-label="Mark range as junk" onClick={onAdd}><Icon name="plus" size={14} /></button>
        {list.length > 1 && <button className="icon-btn" title="Include every junk area again" aria-label="Include all junk again" onClick={onIncludeAll}><Icon name="undo" size={14} /></button>}
      </>}>
      <div role="list" aria-label="Junk">
        {list.map(j => {
          const n = j.end - j.start, row = bytesOf(j, JUNK_ROW_BYTES), range = `${bankAdr(A, j.start)}–$${h4(j.end - 1)}`;
          return (
            <div key={j.start} role="listitem" className="file-row junk-row" onClick={() => onGo(j)}
              title={`${range}, ${n} byte${n === 1 ? '' : 's'}: left out of the listing, the source and the output. Click to go to where it was\n\n${hex(bytesOf(j, JUNK_TIP_BYTES))}${n > JUNK_TIP_BYTES ? ' …' : ''}`}>
              <Icon name="trash" size={14} />
              <div className="file-meta">
                <div className="file-name mono">{range}</div>
                <div className="muted mono small">{fmtBytes(n)} · {hex(row)}{n > JUNK_ROW_BYTES ? ' …' : ''}</div>
              </div>
              <button className="icon-btn" title={`Include ${range} again: back in the listing, the source and the output`} aria-label={`Include ${range} again`} onClick={e => { e.stopPropagation(); onInclude(j); }}><Icon name="undo" size={13} /></button>
            </div>
          );
        })}
      </div>
      <p className="side-hint">Junk is left out of the listing, the source and the output; unlike Exclude from the build, nothing of it is written. Only here can it be put back.</p>
    </SideSection>
  );
}

/**
 * The view offsets (spec 10.4) by address: the bytes, where the listing shows them and how far, with the name of their
 * first byte there. A click goes to them, the pencil shows them elsewhere and the cross where they are loaded again. One
 * the listing cannot show any more (its bytes are not loaded, or relocated) says why.
 */
function ViewOffsetsSection({ list, shown, onGo, onEdit, onRemove, onRemoveAll, A, R }: ViewOffsetsProps & { A: AnalysisResult; R: RenderResult }) {
  return (
    <SideSection id="offsets" title="View offsets" summary={`${list.length} area${list.length === 1 ? '' : 's'}`}
      actions={list.length > 1 ? <button className="icon-btn" title="Show every area where it is loaded again" aria-label="Remove all view offsets" onClick={onRemoveAll}><Icon name="x" size={14} /></button> : undefined}>
      <div role="list" aria-label="View offsets">
        {list.map(o => {
          const n = o.end - o.start, on = shown.some(x => x.start === o.start && x.end === o.end && x.to === o.to);
          const why = on ? null : viewOffsetProblem(A, shown, o.start, o.end, o.to) ?? 'another view offset is in the way.';
          const range = `${bankAdr(A, o.start)}–$${h4(o.end - 1)}`, at = `$${h4(o.to)}–$${h4(o.to + n - 1)}`, name = on ? R.labels.get(o.start)?.name : undefined;
          return (
            <div key={o.start} role="listitem" className={cx('file-row voff-row', !on && 'off')} onClick={() => onGo(o)}
              title={on ? `${range} (${n} byte${n === 1 ? '' : 's'}) is shown at ${at} in the listing only: the .asm keeps it where it is loaded. Click to go to it` : `Not shown: ${why}`}>
              <Icon name="target" size={14} />
              <div className="file-meta">
                <div className="file-name mono">{range}</div>
                <div className="muted mono small">{on ? `at $${h4(o.to)} · ${shiftText(o)} · ${fmtBytes(n)}${name ? ` · ${name}` : ''}` : `not shown: ${why}`}</div>
              </div>
              <button className="icon-btn" title={`Show ${range} at another address`} aria-label={`Change where ${range} is shown`} onClick={e => { e.stopPropagation(); onEdit(o); }}><Icon name="pencil" size={13} /></button>
              <button className="icon-btn" title={`Show ${range} where it is loaded again`} aria-label={`Remove the offset of ${range}`} onClick={e => { e.stopPropagation(); onRemove(o.start); }}><Icon name="x" size={13} /></button>
            </div>
          );
        })}
      </div>
      <p className="side-hint">The listing shows these bytes at another address, with the labels they have there. The .asm, the output and the round trip keep them where they are loaded.</p>
    </SideSection>
  );
}

/**
 * The project's cartridge (spec 13.9): its banks with their chips, where the CPU sees them and how big they are. A
 * bank opens with a click as the project's files (Ctrl+Z goes back); + adds its chips that fit beside the open ones.
 * The export and Build & Run rebuild the whole image, the chips not opened from their bytes.
 */
function CartridgeSection({ crt, name, project, onOpenBank, onOneSource }: { crt: Crt; name: string; project: Project; onOpenBank: (bank: number, leave?: boolean) => void; onOneSource: (on: boolean) => void }) {
  const one = !!project.settings.cartOneSource, asm = project.settings.assembler;
  const banks = useMemo(() => crtBanks(crt), [crt]);
  const open = new Set(project.files.map(f => f.chip).filter((c): c is number => c != null));
  const boot = bootBank(crt);
  const inProject = banks.filter(b => b.chips.some(c => open.has(c.index))).length;
  const kb = (n: number) => (n % 1024 ? `${n} B` : `${n / 1024} KB`);
  return (
    <SideSection id="cart" title="Cartridge" summary={name}>
      <div className="disk-head mono small" title={`${name}: ${crtTypeName(crt.hw)} (type ${crt.hw}), EXROM ${crt.exrom} GAME ${crt.game}, ${crt.chips.length} CHIP packet${crt.chips.length === 1 ? '' : 's'}`}>
        <Icon name="chip" size={13} /><span className="disk-title">{crt.name ? `"${crt.name}"` : name}</span><span className="muted">{crtTypeName(crt.hw)}</span>
      </div>
      {project.cart?.repaired && <div className="side-hint cart-repaired" role="note" aria-label="The image was repaired"><Icon name="warn" size={12} /> Repaired when it was opened: {project.cart.repaired}.</div>}
      <div className="disk-list" role="list" aria-label={`Banks of ${name}`}>
        {banks.map(({ bank, chips }) => {
          const on = chips.some(c => open.has(c.index));
          const where = chips.map(c => `$${h4(chipAddress(crt, c))}`).join(' + ');
          const what = chips.map(c => `${chipTypeName(c.type)} at $${h4(chipAddress(crt, c))}${chipAddress(crt, c) !== c.load ? ` (the file says $${h4(c.load)})` : ''}, ${c.data.length} bytes`).join('; ');
          return (
            <div key={bank} role="listitem" className={cx('disk-row cart-row', on && 'on', !on && 'out')} tabIndex={0}
              title={`${on ? 'Go to bank' : 'Add bank'} ${bank}${bank === boot ? ', the bank the C64 starts in' : ''}: ${what}`}
              onClick={() => onOpenBank(bank)} onKeyDown={e => { if (e.key === 'Enter') onOpenBank(bank); }}>
              <span className="mono small disk-blocks">{bank}</span>
              <span className="mono disk-name">{where}{bank === boot ? <span className="muted"> · start</span> : null}</span>
              <span className="mono small muted">{kb(chips.reduce((n, c) => n + c.data.length, 0))}</span>
              {!on ? <button className="icon-btn" title={`Add bank ${bank} to this project`} aria-label={`Add bank ${bank} to this project`} onClick={e => { e.stopPropagation(); onOpenBank(bank); }}><Icon name="plus" size={13} /></button>
                : inProject > 1 ? <button className="icon-btn cart-leave" title={`Leave bank ${bank} out of the project (the export takes it from the cartridge as it is)`} aria-label={`Leave bank ${bank} out of the project`} onClick={e => { e.stopPropagation(); onOpenBank(bank, true); }}><Icon name="x" size={12} /></button> : <span />}
            </div>
          );
        })}
      </div>
      <label className="check small cart-one" title={asm === '64tass'
        ? `Every bank in one 64tass source, ${crtSourceName(crtBase({ name }))}, which writes the whole cartridge by itself: the header, then each CHIP packet with its chip's code where it runs (.logical), each bank in a namespace (the same names can be in several banks). Off: a source per chip and one for the image`
        : `Every bank in one Kick Assembler source, ${crtSourceName(crtBase({ name }))}, which writes the whole cartridge by itself: each chip in a segment, each bank in a namespace (the same names can be in several banks), the header and CHIP packets last. Off: a source per chip and one for the image`}>
        <input type="checkbox" checked={one} onChange={e => onOneSource(e.target.checked)} /> All banks in one .asm
      </label>
      <div className="side-hint">{cartModeName(crt.mode)} · every bank is in the listing, one after the other · a click goes to a bank, + adds one, × leaves one out · the export and Build &amp; Run rebuild the whole .crt</div>
    </SideSection>
  );
}

/** The mounted .d64 or .g64, listed the way the 1541 lists it, in Mimir's list or (Settings → General) as the C64's
 *  screen after LOAD"$",8 and LIST, where Aa switches the character set. A PRG opens with a click or Enter; + adds it
 *  to the project. Enter's default is prevented: it would also press the button a dialog the opening shows has focused
 *  ("The work is not saved" → Save as a project…) */
function DiskSection({ disk, set, open, onEject, onOpenFromDisk, onFileMenu, onShowSpindle, onShowBitfire, onShowBooze, onShowSparkle, onShowKrill, onShowCovert, onShowDloc, onShowIffl, onShowPirateSlayer, onShowParaProtect, onShowDiskSpeed }: { disk: MountedDisk; set?: MediaSet; open: ReadonlySet<D64File>; onEject: () => void; onOpenFromDisk: (f: D64File, add: boolean) => void; onFileMenu?: (f: D64File, x: number, y: number) => void; onShowSpindle: () => void; onShowBitfire: () => void; onShowBooze: () => void; onShowSparkle: () => void; onShowKrill: () => void; onShowCovert: () => void; onShowDloc: () => void; onShowIffl: () => void; onShowPirateSlayer: () => void; onShowParaProtect: () => void; onShowDiskSpeed: () => void }) {
  const { img } = disk;
  // Settings → General: the directory as a C64 lists it, and its character set switched as Commodore+Shift does (for
  // this disk; null: as the listing leaves it)
  const c64 = useUi(s => s.diskLook) === 'c64';
  const [lower, setLower] = useState<{ bytes: Uint8Array; lower: boolean } | null>(null);
  const lowerNow = lower?.bytes === disk.bytes ? lower.lower : null;
  const kindOf = (f: D64File) => `${f.closed ? '' : '*'}${f.type}${f.locked ? '<' : ''}`;
  const titleOf = (f: D64File) => (f.pastEnd ? pastEndText(f, f.pastEnd, img.tracks)
    : f.type === 'PRG' ? `Open ${f.name} (${f.blocks} blocks)${open.has(f) ? ': it is in the project' : ''}. ↑ ↓ go from file to file, Alt+↓ / Alt+↑ open the next and the one before` : 'Only PRG files can be opened');
  // files that go on past the image's last track: the disk had more tracks than the image holds
  const cut = img.files.filter(f => f.pastEnd);
  const actions = <>
    {c64 && <button className={cx('icon-btn c64-case', lowerNow && 'on')} aria-pressed={!!lowerNow}
      title={lowerNow ? 'Upper case and graphics, as Commodore+Shift switches the C64 back' : 'Lower and upper case, as Commodore+Shift switches the C64'}
      aria-label="Lower case character set" onClick={() => setLower({ bytes: disk.bytes, lower: !(lowerNow ?? false) })}>Aa</button>}
    {set && <button className="icon-btn" title={`Add disk images beside ${set.names.length > 1 ? 'the disks mounted' : disk.name}: they are mounted after ${set.names.length > 1 ? 'them' : 'it'}, ready to go into drive 8 when a game or a demo asks for its next disk (several can be picked)`} aria-label="Add disk images" onClick={set.onAdd}><Icon name="plus" size={14} /></button>}
    <button className="icon-btn" title={set && set.names.length > 1 ? `Eject ${disk.name} and the other ${set.names.length - 1} disk${set.names.length === 2 ? '' : 's'} mounted` : `Eject ${disk.name}`} aria-label="Eject disk" onClick={onEject}><Icon name="eject" size={14} /></button>
  </>;
  return (
    <SideSection id="disk" title="Disk" summary={set && set.names.length > 1 ? `"${img.name}" ${set.at + 1}/${set.names.length}` : `"${img.name}"`} actions={actions}>
      {set && set.names.length > 1 && <MediaSwitch kind="disk" names={set.names} at={set.at} onPut={set.onPut} onNext={set.onNext} onMenu={set.onMenu} className="side-media" />}
      {disk.repaired && <div className="side-hint cart-repaired" role="note" aria-label="The image was repaired"><Icon name="warn" size={12} /> Repaired when it was mounted: {disk.repaired}.</div>}
      {c64 ? <DiskScreen disk={disk} open={open} lower={lowerNow} onOpenFromDisk={onOpenFromDisk} listKeys={listKeys} titleOf={titleOf} kindOf={kindOf} /> : <>
      <div className="disk-head mono small" title={disk.path ?? disk.name}><Icon name="disk" size={13} /><span className="disk-title">"{img.name}"</span><span className="muted">{img.id} {img.dosType}</span></div>
      <div className="disk-list" role="list" aria-label={`Files on ${disk.name}`}>
        {img.files.map((f, i) => {
          const prg = f.type === 'PRG';
          return (
            <div key={i} role="listitem" className={cx('disk-row', !prg && 'off', open.has(f) && 'on', f.pastEnd && 'cut')} aria-current={open.has(f) || undefined}
              title={titleOf(f)}
              onContextMenu={onFileMenu && (e => { e.preventDefault(); onFileMenu(f, e.clientX, e.clientY); })}
              tabIndex={prg ? 0 : -1} onClick={() => { if (prg) onOpenFromDisk(f, false); }} onKeyDown={e => { if (listKeys(e)) return; if (prg && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onOpenFromDisk(f, false); } }}>
              <span className="mono small disk-blocks">{f.blocks}</span>
              <span className="mono disk-name">"{f.name}"</span>
              <span className="mono small muted">{kindOf(f)}</span>
              {prg ? <button className="icon-btn" title={`Add ${f.name} to this project`} aria-label={`Add ${f.name} to this project`} onClick={e => { e.stopPropagation(); onOpenFromDisk(f, true); }}><Icon name="plus" size={13} /></button> : <span />}
            </div>
          );
        })}
        {!img.files.length && <div className="muted small">No files on this disk.</div>}
      </div>
      </>}
      {cut.length > 0 && (
        <div className="disk-sides disk-cut small" role="note" title="The image ends at its last track, but these files' sector chains go on past it: the disk was made with more tracks (40 for most such disks) and copied into a smaller image. The missing blocks are not in the file; another copy of the release may have them">
          Cut short: this image holds {img.tracks} tracks, and {cut.map(f => `"${f.name}"`).join(', ')} go{cut.length === 1 ? 'es' : ''} on past them
        </div>
      )}
      {!set && disk.sides.length > 0 && (
        <div className="disk-sides muted small" title="The release's next disks or sides, from the disk's folder (or dropped with it): Sindri turns to them, in this order, when the program asks for another side and waits">
          Then {disk.sides.map(s => s.name).join(', ')}
        </div>
      )}
      {disk.spindle && (
        <div className="disk-spindle">
          <span><b>Spindle 3 disk:</b> {disk.spindle.jobs.length} job{disk.spindle.jobs.length === 1 ? '' : 's'} the loader reads, not files</span>
          <button className="btn small" onClick={onShowSpindle}>Load script</button>
        </div>
      )}
      {disk.bitfire && (
        <div className="disk-spindle">
          <span><b>Bitfire disk:</b> {disk.bitfire.files.length} file{disk.bitfire.files.length === 1 ? '' : 's'} the loader reads, not in the directory</span>
          <button className="btn small" onClick={onShowBitfire}>Bitfire script</button>
        </div>
      )}
      {disk.booze && (
        <div className="disk-spindle">
          <span><b>BoozeLoader disk:</b> {disk.booze.files.length} file{disk.booze.files.length === 1 ? '' : 's'} the loader reads, not in the directory</span>
          <button className="btn small" onClick={onShowBooze}>Booze script</button>
        </div>
      )}
      {disk.sparkle && (
        <div className="disk-spindle">
          <span><b>Sparkle disk:</b> {disk.sparkle.bundles.length} bundle{disk.sparkle.bundles.length === 1 ? '' : 's'} of files the loader reads, not in the directory</span>
          <button className="btn small" onClick={onShowSparkle}>Sparkle script</button>
        </div>
      )}
      {disk.krill && (
        <div className="disk-spindle">
          <span><b>Krill's loader:</b> {disk.krill.files.filter(f => f.unpacked).length} files packed with {krillPackerName(disk.krill)}, {disk.krill.by === 'ts'
            ? `loaded by their track and sector${disk.krill.files.some(f => f.entry < 0) ? ` (${disk.krill.files.filter(f => f.entry < 0).length} not in the directory)` : ''}`
            : disk.krill.by == null ? 'loaded by name or by track and sector (no call in the files says which)' : "loaded in the directory's order"}</span>
          <button className="btn small" onClick={onShowKrill}>Krill script</button>
        </div>
      )}
      {disk.iffl && (
        <div className="disk-spindle">
          <span><b>IFFL:</b> {disk.iffl.files.map(f => `"${f.name}"`).join(', ')} {disk.iffl.files.length === 1 ? 'is' : 'are'} no program but {disk.iffl.files.reduce((a, f) => a + f.parts.length, 0)} parts in one file, which the game loads by number</span>
          <button className="btn small" onClick={onShowIffl}>IFFL parts</button>
        </div>
      )}
      {disk.covert && (
        <div className="disk-spindle">
          <span><b>Covert Bitops loader:</b> {covertSummary(disk.covert)}; files loaded by name{disk.covert.tool ? `, laid out by ${disk.covert.tool}` : ''}</span>
          <button className="btn small" onClick={onShowCovert}>Covert script</button>
        </div>
      )}
      {disk.dloc && (
        <div className="disk-spindle">
          <span><b>DLoC's loader:</b> {dlocSummary(disk.dloc)}; files loaded by name</span>
          <button className="btn small" onClick={onShowDloc}>DLoC script</button>
        </div>
      )}
      {disk.pirateslayer && (
        <div className="disk-spindle">
          <span><b>Pirate Slayer:</b> {disk.pirateslayer.keys.length ? `the key on track ${disk.pirateslayer.keys.map(k => k.track).join(' and ')}, no SYNC` : disk.pirateslayer.format === 'D64' ? 'a D64 has no key track: the boot fails its check' : 'no key track on the image'}{disk.pirateslayer.boot ? `; boot ${disk.pirateslayer.boot.files.join(' → ')}` : ''}{disk.pirateslayer.files.length ? `; ${disk.pirateslayer.files.length} file${disk.pirateslayer.files.length === 1 ? '' : 's'} outside the directory` : ''}</span>
          <button className="btn small" onClick={onShowPirateSlayer}>Pirate Slayer</button>
        </div>
      )}
      {disk.paraprotect && (() => {
        const p = disk.paraprotect, n = (k: string) => p.files.filter(f => f.kind === k).length, s = (k: number) => (k === 1 ? '' : 's');
        return (
          <div className="disk-spindle">
            <span><b>Para-Protect:</b> the boot's loader reads {n('loader')} file{s(n('loader'))} by track and sector{n('page') ? `, the game ${n('page')} page${s(n('page'))} past track 35` : ''}{p.ownDirectory ? `; ${n('own')} file${s(n('own'))} in the game's own directory at ${p.ownDirectory.track}/${p.ownDirectory.sector}` : ''}</span>
            <button className="btn small" onClick={onShowParaProtect}>Para-Protect</button>
          </div>
        );
      })()}
      {disk.diskspeed && (() => {
        const p = disk.diskspeed, n = p.files.length;
        return (
          <div className="disk-spindle">
            <span><b>Disk-Speed:</b> the loader's table at {p.table.track}/{p.table.sector} has {n} file{n === 1 ? '' : 's'} the directory does not list{p.files.some(f => !f.ok) ? ` (${p.files.filter(f => !f.ok).length} with a wrong checksum)` : ''}; {p.keyFrom === 'errors' ? `the key $${p.key.toString(16).padStart(2, '0')} from the checksum errors of ${p.checks.map(c => `${c.track}/${c.sector}`).join(' and ')}` : 'no checksum errors on this image (a copy)'}</span>
            <button className="btn small" onClick={onShowDiskSpeed}>Disk-Speed</button>
          </div>
        );
      })()}
      {disk.ocean && (() => {
        // the loader loads the directory's own files: no tab, the file with the loader opens from here
        const p = disk.ocean, f = img.files.find(x => x.name === p.loader.name && x.track === p.loader.track && x.sector === p.loader.sector);
        return (
          <div className="disk-spindle tall">
            <span><b>Ocean's disk loader:</b> {p.summary.replace(/^Ocean's disk loader \((.+?)\): /, '$1: ')}</span>
            {f && <button className="btn small" title={`Open "${f.name}", the file with the loader: its drive code is in the Drive code tab`} onClick={() => onOpenFromDisk(f, false)}>Loader file</button>}
          </div>
        );
      })()}
      <div className="side-hint">{c64 ? '' : `${img.freeBlocks} blocks free · `}{img.tracks !== 35 ? `${img.tracks} tracks · ` : ''}{img.format === 'G64' ? 'G64 (GCR tracks) · ' : ''}in drive 8 on Build &amp; Run</div>
    </SideSection>
  );
}

/** ↑ ↓ Home End in a list of files to open (the disk's, the tape's): the focus goes to the next one that opens, and the
 *  listing does not move its cursor as well. True when the key was one of them */
function listKeys(e: KeyboardEvent<HTMLElement>): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return false;
  e.preventDefault(); e.stopPropagation();
  const rows = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role=listitem][tabindex="0"]') ?? [])];
  const i = rows.indexOf(e.currentTarget);
  (e.key === 'ArrowDown' ? rows[i + 1] : e.key === 'ArrowUp' ? rows[i - 1] : e.key === 'Home' ? rows[0] : rows[rows.length - 1])?.focus();
  return true;
}

/** a file of the tape that opens: one with its load address and data, not a SEQ file or the end-of-tape marker */
export const tapeOpens = (f: TapeFile): boolean => f.load != null && f.data.length > 0 && f.type !== 'SEQ' && f.type !== 'END';

/** a time on the tape, as a datasette's counter would not show it but a player does: m:ss */
export const tapeTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const TAPE_FORMAT: Record<TapeFile['format'], string> = { cbm: 'KERNAL', tapetool: 'TapeTool', turbotape: 'Turbo Tape', freeload: 'Freeload', usgold: 'US Gold', megasave: 'Mega-Save', melbourne: 'Melbourne House', burner: 'Burner', novaload: 'Novaload', ocean: 'Ocean', wildload: 'Wildload', microload: 'Microload', cyberload: 'Cyberload', firebird: 'Firebird', t64: 'T64' };

/** The tape in the datasette (13.5e), its files in tape order with where each starts. A file opens with a click (a KERNAL
 *  file with loader code in its header opens with the header as a second file); + adds it to the project. A T64 tape
 *  archive (13.5j) lists its directory, each file by its entry number. As on a C64 (Settings → General) the files are
 *  the directory they would make on a disk, as LOAD"$",8 and LIST list it (core's tapeDirectory), the turbo loaders'
 *  too; FOUND switches to the lines LOAD prints as it searches the tape (core's tapeScreen), where a turbo loader's
 *  files, which the KERNAL does not see, are listed under the screen; Aa switches the character set. */
function TapeSection({ tape, set, open, onEject, onOpenFromTape, onShowTape, onFileMenu }: { tape: MountedTape; set?: MediaSet; open: ReadonlySet<TapeFile>; onEject: () => void; onOpenFromTape: (f: TapeFile, add: boolean) => void; onShowTape: () => void; onFileMenu?: (f: TapeFile, x: number, y: number) => void }) {
  const { img } = tape;
  const tt = img.files.filter(f => f.format === 'tapetool').length;
  const t64 = img.t64;
  const c64 = useUi(s => s.diskLook) === 'c64';
  const [lower, setLower] = useState<{ bytes: Uint8Array; lower: boolean } | null>(null);
  // FOUND: LOAD's search instead of the directory
  const [found, setFound] = useState(false);
  const dir = useMemo(() => (c64 && !found ? tapeDirectory(img, tape.name) : null), [c64, found, img, tape.name]);
  const screen = useMemo(() => (c64 && found ? tapeScreen(img) : null), [c64, found, img]);
  const shown = dir ?? screen;
  const lowerNow = shown ? (lower?.bytes === tape.bytes ? lower.lower : shown.lower) : null;
  const items = useMemo(() => (dir ? screenItems<TapeFile>(dir.rows, part => { const p = dir.parts[part]; return p.kind === 'entry' && p.file != null ? img.files[p.file] ?? null : null; }, tapeOpens)
    : screen ? screenItems<TapeFile>(screen.rows, part => { const p = screen.parts[part]; return p.kind === 'found' ? img.files[p.file] ?? null : null; }, tapeOpens) : []), [dir, screen, img]);
  // under the screen: the files the KERNAL does not see (a turbo loader's) and those other names printed over, not the
  // end-of-tape marker, which the C64 shows nothing of either
  const off = useMemo(() => { const on = new Set(items.map(i => i.file)); return img.files.filter(f => !on.has(f) && !(f.format === 'cbm' && f.type === 'END')); }, [items, img]);
  /** a file's directory line as a screen reader reads it: 49 "DEMO" TPRG */
  const dirLabel = (f: TapeFile) => { const e = tapeDirEntry(f); return e ? `${e.blocks} "${f.name}" ${e.splat === 0x54 ? 'T' : ''}${e.type}` : f.name; };
  const where = (f: TapeFile) => (f.load != null ? `$${h4(f.load)}-$${h4((f.load + Math.max(1, f.data.length) - 1) & 0xffff)}` : `${f.data.length} bytes`);
  const titleOf = (f: TapeFile) => {
    const can = tapeOpens(f);
    const why = !can ? (f.type === 'SEQ' ? 'A SEQ file: data, not a program' : f.type === 'END' ? 'The end-of-tape marker' : f.t64 && f.load == null ? 'A C64S memory snapshot, not a program' : f.load == null ? 'Its load address is not on the tape: the boot loader knows it' : 'It holds no data') : '';
    return `${f.errors.length ? `${f.errors.join('; ')}. ` : ''}${f.note ? `${f.note}. ` : ''}${can ? `Open ${f.name} (${TAPE_FORMAT[f.format]}, ${where(f)}${f.headerCode ? ', with its header: the tape buffer at $033c holds code' : ''})${open.has(f) ? ': it is in the project' : ''}. ↑ ↓ go from file to file, Alt+↓ / Alt+↑ open the next and the one before` : why}`;
  };
  const row = (f: TapeFile, i: number) => {
    const can = tapeOpens(f);
    return (
      <div key={i} role="listitem" className={cx('disk-row tape-row', !can && 'off', f.errors.length > 0 && 'bad', open.has(f) && 'on')} aria-current={open.has(f) || undefined} title={titleOf(f)}
        onContextMenu={onFileMenu && (e => { e.preventDefault(); onFileMenu(f, e.clientX, e.clientY); })}
        tabIndex={can ? 0 : -1} onClick={() => { if (can) onOpenFromTape(f, false); }} onKeyDown={e => { if (listKeys(e)) return; if (can && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onOpenFromTape(f, false); } }}>
        <span className="mono small disk-blocks" title={t64 ? `Entry ${f.id} of the directory` : undefined}>{t64 ? f.id : tapeTime(f.seconds)}</span>
        <span className="mono disk-name">{f.format === 'tapetool' ? f.name : `"${f.name}"`}{f.headerCode ? <span className="muted"> +header</span> : null}</span>
        <span className="mono small muted">{f.format === 't64' ? (f.load == null ? 'FRZ' : f.type) : f.format === 'cbm' ? f.type : TAPE_FORMAT[f.format]}{f.backwards ? ' ◂' : ''}</span>
        {can ? <button className="icon-btn" title={`Add ${f.name} to this project`} aria-label={`Add ${f.name} to this project`} onClick={e => { e.stopPropagation(); onOpenFromTape(f, true); }}><Icon name="plus" size={13} /></button> : <span />}
      </div>
    );
  };
  const actions = <>
    {c64 && <button className={cx('icon-btn c64-case', found && 'on')} aria-pressed={found}
      title={found ? 'The directory the tape’s files would make on a disk, as LOAD"$",8 and LIST list it' : 'What LOAD prints as it searches the tape: a FOUND line for each header the KERNAL reads'}
      aria-label="LOAD's search of the tape" onClick={() => setFound(v => !v)}>FOUND</button>}
    {shown && <button className={cx('icon-btn c64-case', lowerNow && 'on')} aria-pressed={!!lowerNow}
      title={lowerNow ? 'Upper case and graphics, as Commodore+Shift switches the C64 back' : 'Lower and upper case, as Commodore+Shift switches the C64'}
      aria-label="Lower case character set" onClick={() => setLower({ bytes: tape.bytes, lower: !lowerNow })}>Aa</button>}
    {set && <button className="icon-btn" title={`Add tape images beside ${set.names.length > 1 ? 'the tapes there' : tape.name}: they go after ${set.names.length > 1 ? 'them' : 'it'}, ready to go into the datasette when a game asks for its next tape or side (several can be picked)`} aria-label="Add tape images" onClick={set.onAdd}><Icon name="plus" size={14} /></button>}
    <button className="icon-btn" title={set && set.names.length > 1 ? `Eject ${tape.name} and the other ${set.names.length - 1} tape${set.names.length === 2 ? '' : 's'}` : `Eject ${tape.name}`} aria-label="Eject tape" onClick={onEject}><Icon name="eject" size={14} /></button>
  </>;
  const why = (f: TapeFile) => (dir ? 'names that control codes in other names printed over' : f.format === 't64' ? (f.load == null ? 'C64S snapshots, which VICE does not find' : 'names that control codes in other names printed over')
    : f.format !== 'cbm' ? 'files in a turbo loader’s format, which the KERNAL does not see' : f.type === 'DATA' ? 'data without a header' : 'names that control codes in other names printed over');
  const offWhy = [...new Set(off.map(why))].join('; ');
  return (
    <SideSection id="tape" title="Tape" summary={set && set.names.length > 1 ? `${tape.name} ${set.at + 1}/${set.names.length}` : tape.name} actions={actions}>
      {set && set.names.length > 1 && <MediaSwitch kind="tape" names={set.names} at={set.at} onPut={set.onPut} onNext={set.onNext} onMenu={set.onMenu} className="side-media" />}
      {shown ? <>
        {dir ? <C64Screen rows={dir.rows} lower={!!lowerNow} cursor={dir.cursor} items={items} label={`Files on ${tape.name}, as a C64 lists them`}
          open={open} onOpen={onOpenFromTape} listKeys={listKeys} titleOf={titleOf} labelOf={dirLabel} nameOf={f => f.name} />
          : <C64Screen rows={shown.rows} lower={!!lowerNow} cursor={null} items={items} label={`Files on ${tape.name}, as a C64 finds them`}
            open={open} onOpen={onOpenFromTape} listKeys={listKeys} titleOf={titleOf} labelOf={f => `FOUND ${f.name}`} nameOf={f => f.name} />}
        {off.length > 0 && <>
          <div className="side-hint c64-off">Not on the screen: {offWhy}</div>
          <div className="disk-list" role="list" aria-label={`Files on ${tape.name} that are not on the C64's screen`}>{off.map(f => row(f, img.files.indexOf(f)))}</div>
        </>}
      </> : <>
        <div className="disk-head mono small" title={tape.path ?? tape.name}><Icon name="tape" size={13} /><span className="disk-title">{tape.name}</span><span className="muted">{t64 ? 'T64' : tapeTime(img.seconds)}</span></div>
        <div className="disk-list" role="list" aria-label={`Files on ${tape.name}`}>
          {img.files.map(row)}
          {!img.files.length && <div className="muted small">{t64 ? 'No files in the T64’s directory.' : 'No files in a format known here (KERNAL, TapeTool, Turbo Tape, Freeload, US Gold, Cyberload).'}</div>}
        </div>
      </>}
      {(img.unknown.length > 0 || tt > 0) && (
        <div className="disk-spindle">
          <span>{tt ? <><b>TapeTool tape:</b> {tt} turbo file{tt === 1 ? '' : 's'} its boot loader reads{img.unknown.length ? '; ' : ''}</> : null}
            {img.unknown.length ? <><b>Turbo data</b> no format here reads ({img.unknown.length} stretch{img.unknown.length === 1 ? '' : 'es'}): Sindri reads it, running the boot file with the tape in its datasette</> : null}</span>
          <button className="btn small" onClick={onShowTape}>{tt ? 'TapeTool script' : 'Tape'}</button>
        </div>
      )}
      <div className="side-hint">{img.files.length} file{img.files.length === 1 ? '' : 's'} · {t64 ? `T64${t64.name ? ` "${t64.name}"` : ''}` : `TAP v${img.version}`} · in the datasette on Build &amp; Run</div>
    </SideSection>
  );
}

const LOADER_ROLE: Record<LoaderPart['role'], string> = { resident: 'on the C64', drivecode: 'drive code', command: 'drive command', install: 'installer', tape: 'tape loader', kernal: 'KERNAL LOAD', text: 'its name' };

/** The fast, IRQ and tape loaders the analysis found (spec 8.11c): what each is, how it works and where its parts are. */
function LoadersSection({ A, packed, onNavigate }: { A: AnalysisResult; packed: boolean; onNavigate: (a: Addr) => void }) {
  return (
    <SideSection id="loaders" title="Loaders" className="loader-sec" summary={A.loaders.length ? `${A.loaders.length} found` : 'none found'}>
      {A.loaders.length ? A.loaders.map((l, i) => (
        <div key={`${l.id}-${i}`} className="loader" aria-label={l.name}>
          <div className="loader-name">{l.name}{l.sure === 'likely' && <span className="pill" title="Found by what loaders do (drive code, drive commands, a receive loop), not by its own code">by its traits</span>}</div>
          <div className="muted small">{l.how}</div>
          <ul className="loader-parts">
            {l.parts.slice(0, 12).map((p, i) => (
              <li key={i} className={p.outside ? 'outside' : undefined}>{p.outside
                ? <span className="mono" title={p.what}>${h4(p.start)}–${h4(p.end - 1)}</span>
                : <button className="mono" title={`${p.what}\nClick to go there`} onClick={() => onNavigate(p.start)}>{bankAdr(A, p.start)}–${h4(p.end - 1)}</button>}
              <span>{LOADER_ROLE[p.role]}{p.outside && ' · not opened'}</span></li>
            ))}
            {l.parts.length > 12 && <li className="muted">and {l.parts.length - 12} more, marked in the listing</li>}
          </ul>
          {l.parts.some(p => p.outside) && <p className="side-hint">Part of it is in the snapshot's zero page or stack, which is not opened. Tick <i>VICE snapshots: include the zero page and the stack</i> in Settings → Analysis and open the snapshot again to see it.</p>}
        </div>
      )) : <p className="side-hint">{packed ? 'None found: the program is packed, and its loader with it. Unpack it (the notice above the listing) to find it.' : 'No fast, IRQ or tape loader found, and no KERNAL LOAD.'}</p>}
    </SideSection>
  );
}

/** How Build & Run starts the first file in VICE (see App.runBuild and prepareVice); `snapshot`: where the snapshot the
 *  project was opened from goes on, which Build & Run restarts instead; `port`: $01 as the program starts at `ep` (what
 *  Sindri saw there when Unpack set it); `io`: the I/O it started in there (Sindri saw it differ from READY's) */
function viceStartText(A: AnalysisResult, ep: Addr | null, snapshot?: string | null, port?: number | null, io?: StartIo | null): { text: string; warn?: boolean } {
  if (snapshot) return { text: `VICE restarts the snapshot as it was taken (${snapshot}); the start is for the analysis` };
  const f0 = A.files[0];
  const overSystem = !!f0 && overwritesSystemArea(f0.load, f0.bytes.length);
  // (a program over the screen at READY would lose the bytes typing writes there; one with I/O of its own needs a
  // routine that sets it, which the monitor puts in)
  const monitor = !!f0 && (startsFromMonitor(f0.load, f0.bytes.length) || !!io);
  const p = port != null && port !== 0x37 ? port : null;
  const withIo = io ? `, after a routine sets the I/O it started in (${ioSummary(io)}${io.color ? ', the colour RAM' : ''})` : '';
  if (ep != null && A.owner[ep] === 0) return { text: monitor ? `VICE loads it from the monitor and jumps to $${h4(ep)}${p != null ? ` with $01 = $${h2(p)}` : ''}${withIo}`
    : p != null ? `VICE loads it and starts it at $${h4(ep)} with $01 = $${h2(p)}, through a stub at $${h4(START_STUB)} (sys ${START_STUB})` : `VICE loads it and types sys ${ep}` };
  if (ep != null && A.owner[ep] > 0) return { text: 'VICE starts it with RUN: the start is in another file', warn: true };
  return overSystem ? { text: `VICE starts it with RUN, which cannot work: it overwrites $${h4(SYSTEM_AREA.start)}-$${h4(SYSTEM_AREA.end - 1)}. Set a start.`, warn: true } : { text: 'VICE starts it with RUN, no start address' };
}

/** Where the program starts: detected (BASIC SYS target or the load address) or typed in by the user. */
function ProgramStart({ A, R, project, onNavigate, onSetStart, startLoad = null }: Pick<SidebarProps, 'A' | 'R' | 'project' | 'onNavigate' | 'onSetStart' | 'startLoad'>) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const sys = A.basics.find(b => b.sys != null)?.sys;
  const detected = sys != null ? { a: sys, from: 'BASIC SYS' } : A.files[0] ? { a: A.files[0].load, from: 'load address' } : null;
  const user = project.entryPoint != null && A.owner[project.entryPoint] >= 0;
  const name = A.entry != null ? R.labels.get(A.entry)?.name : undefined;
  // a project opened from a snapshot: where the CPU was when it was taken
  const vsf = project.files.find(f => f.vsf)?.vsf;
  const snapshot = useMemo(() => { if (!vsf) return null; try { const s = parseVsf(vsf); return [s.cpu ? `PC $${h4(s.cpu.pc)}` : null, `$01 = $${h2(s.port.data)}`].filter(Boolean).join(', '); } catch { return null; } }, [vsf]);
  const snap = useMemo(() => snapshotPc(A.files, A.owner), [A.files, A.owner]);
  const vice = viceStartText(A, project.entryPoint, snapshot, project.entryPort, project.entryIo);
  // (how Mimir's C64 starts it, as Debug in the whole C64 does: Build & Run runs it there unless VICE is picked)
  // (with a cartridge attached to Mimir's C64, spec 13.2h: from its reset)
  const attached = useC64Cart(s => s.cart);
  const mimir = useMemo(() => reasmStartText(A, project, startLoad, attached), [A, project, startLoad, attached]);
  const runIn = useUi(s => s.runIn);
  const apply = () => {
    const t = parseGoto(v, n => { for (const [a, l] of R.labels) if (l.name === n) return a; return undefined; });
    if (!('addr' in t)) { setErr('Enter one hex address like $0810 or a label name.'); return; }
    if (A.owner[t.addr] < 0) { setErr(`$${h4(t.addr)} is not part of any loaded file.`); return; }
    setErr(''); setV(''); onSetStart(t.addr);
  };
  return (
    <SideSection id="start" title="Program start" summary={A.entry != null ? `$${h4(A.entry)}` : 'none'}>
      {A.entry != null && <button className="seg-row start-at" onClick={() => onNavigate(A.entry!)}>
        <i style={{ background: 'var(--g-code)' }} /><span className="mono">${h4(A.entry)}</span><span className="seg-name">{name ?? ''}</span>
        <span className={cx('pill', user && 'user')}>{user ? 'set by you' : detected ? detected.from : ''}</span>
      </button>}
      {snap && (snap.loaded
        ? <button className="seg-row start-at" title={`Where the CPU was when VICE saved the snapshot (${regsText(snap)}): click to go there in the listing and the .asm`} onClick={() => onNavigate(snap.pc)}>
          <i style={{ background: 'var(--accent)' }} /><span className="mono">${h4(snap.pc)}</span><span className="seg-name">{nameNear(R.labels, snap.pc) ?? ''}</span>
          <span className="pill">snapshot PC</span>
        </button>
        : <div className="small muted start-pc">Snapshot PC ${h4(snap.pc)}, in {snap.where}</div>)}
      <div className="start-row">
        <input className="mono" aria-label="Program start address" value={v} placeholder="$0810 or a label" spellCheck={false}
          onChange={e => { setV(e.target.value); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') apply(); }} />
        <button className="btn small" onClick={apply}>Set</button>
        {project.entryPoint != null && <button className="btn small ghost" title={`Clear the program start: the analysis uses the detected start again${detected ? ` (${detected.from} $${h4(detected.a)})` : ''} and VICE starts the program with RUN`}
          onClick={() => { setErr(''); setV(''); onSetStart(null); }}><Icon name="x" size={12} />Clear</button>}
      </div>
      {err && <div className="err-text small">{err}</div>}
      {(runIn === 'vice' ? ['vice', 'mimir'] as const : ['mimir', 'vice'] as const).map((w, i) => {
        const t = w === 'vice' ? vice : mimir;
        return <div key={w} className={cx('small start-run', `start-${w}`, i > 0 && 'start-other', t.warn ? 'warn-text' : 'muted')}
          title={w === 'vice' ? `${i ? 'Picked in the menu on the arrow beside Build & Run' : 'Build & Run (F5)'}: built, then started in VICE (x64sc) this way`
            : `${i ? 'Picked in the menu on the arrow beside Build & Run' : 'Build & Run (F5)'}: built, then Debug in Mimir starts it this way in the whole C64 and goes on in the C64's time; Debug in the whole C64 (Ctrl+F5) starts it the same way and stands at its first instruction`}>
          <Icon name="play" size={11} />{i ? 'Or, from the arrow\'s menu' : 'Build & Run (F5)'}: {t.text}</div>;
      })}
    </SideSection>
  );
}
