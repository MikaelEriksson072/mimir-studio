/* Inspector (right column): memory map, block evidence/type/label/comment (or the zero-page variable whose .label line
 * was clicked: its name and comments), graphics/music/text preview. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { structSize, structText, textEncoding, zpPairable, ALL_BANKS, bankRange, banksOf, describePorts, findBlock, h2, h4, kindInfo, loadAddress, MARK_AS, markIdOf, mergeOverride, OPC, portName, portsOf, portText, refsShown, relocAt, relocLoadedAt, shiftText, viewOffsetAt, RAN_READ, RAN_START, type Addr, type AnalysisResult, type Block, type CyclePath, type Project, type RenderResult, FORMATTABLE, type NumberFormat, type CartMode, type SpriteColors } from '@mimir/core';
import { musicPlayerName, type MusicPlayer, type TypeGroup } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, GROUP_LABEL, GROUP_ORDER, groupOfType } from '../lib/util';
import { HelpTip } from './HelpTip';
import type { Sel } from '../lib/types';
import { useUi } from '../store/ui';
import { Heatmap, type CanvasColors, type HeatMode } from './Heatmap';
import { GfxPreview, GfxZoom, PREVIEW_COLORS, type GfxMode } from './GfxPreview';
import { charCount, charIndex, spriteCount, spriteIndex } from '../lib/charzoom';
import { blockMc, sameSpriteColors, spriteColorsOf, spritePairColors } from '../lib/gfxlines';
import type { GfxColors } from '../lib/gfxview';
import { libraryKindOf, libraryTableKindOf } from '../lib/library';
import { CyclesSection } from './Cycles';
import { ColourTablePlayer } from './ColourStrip';
import { isColourBlock } from '../lib/colourlines';
import { asmWords, useAssembler } from '../lib/assembler';
import { kindStyle } from '../lib/kindcolor';

interface InspectorProps {
  A: AnalysisResult; R: RenderResult; project: Project; cursor: Addr | null; sel: Sel | null; colors: CanvasColors;
  /** an Assembler project (spec 10.7): the block is what the sources make, with its line in the sources (`lineOf`,
   *  `onShow` goes there) and its type given in them (`typeRow`: the Type, which changes their marks); null: another
   *  project */
  source?: { lineOf: (a: Addr) => string | null; onShow: (a: Addr) => void; onDraw?: (changes: { addr: Addr; value: number }[]) => void; typeRow?: (blk: { start: Addr; end: Addr }, look: { mc: boolean; colors: GfxColors }) => ReactNode;
    /** a graphics block drawn multicolour, hires or as the VIC registers say (null): its mark in the source says so */
    onMc?: (blk: { start: Addr; end: Addr }, mc: boolean | null) => void } | null;
  heatMode: HeatMode; setHeatMode: (m: HeatMode) => void;
  onNavigate: (a: Addr) => void; onSelect: (s: Addr, e: Addr) => void;
  onMark: (id: string, range?: { start: Addr; end: Addr }) => void; onRename: (a: Addr, name: string) => void;
  onBlockComment: (a: Addr, text: string) => void; onClearOverride: (b: Block) => void;
  /** play the music block that starts at `start`, in Mimir, VICE or DeepSID as `musicPlayer` says (Settings → Toolchain) */
  onPlayMusic?: (start: Addr) => void;
  /** the music, sprite or charset block that starts at `start` to the library (spec 10.6) */
  onAddToLibrary?: (start: Addr) => void;
  musicPlayer?: MusicPlayer;
  onBankZone: (range: { start: Addr; end: Addr }, part: 'port' | 'vicBank', v: number | null) => void;
  onMerge: (dir: 'prev' | 'next', at: Addr) => void;
  /** open the Merge range dialog (start and type from this block) */
  onMergeRange: () => void;
  /** open the Block size dialog for the block at `at` (where it starts and ends) */
  onBlockSize: (at: Addr) => void;
  /** open the Relocate dialog for these bytes (on a relocated block: where it runs), or stop relocating the block loaded
   *  at `start` (spec 8.1b) */
  onRelocate: (range: { start: Addr; end: Addr }) => void; onUnrelocate: (start: Addr) => void;
  /** open the view offset dialog for these bytes (on a view offset: where it is shown), or remove the view offset that
   *  starts at `start` (spec 10.4) */
  onViewOffset: (range: { start: Addr; end: Addr }) => void; onRemoveOffset: (start: Addr) => void;
  onToggleExcluded: (at: Addr) => void;
  /** save the block as data/<label>.bin (loaded with .import binary), or write it in the source again */
  onToggleBinary: (at: Addr) => void;
  /** Mark range as junk… (spec 11.7) from the selection or the block: its bytes left out of the listing, the source and the output */
  onJunk: (range: { start: Addr; end: Addr }) => void;
  /** the number format of a data, table or word block (null: the default) and how many items a row (null: the default);
   *  graphics drawn multicolour or hires (null: as the VIC registers say) */
  onFormat: (b: Block, change: { fmt?: NumberFormat | null; row?: number | null; mc?: boolean | null }) => void;
  /** a sprite block gets `n` sprites (its size in 64-byte steps from its start) */
  onSprites: (b: Block, n: number) => void;
  /** a sprite block's colours, set in its enlarged sprite (null: the Graphics tab's): the listing draws it in them */
  onSpriteColors?: (b: Block, colors: SpriteColors | null) => void;
  /** cycle counting on: the counted range and how to mark a branch as taken */
  cycles?: { path: CyclePath; onToggle: (pc: Addr) => void } | null;
  /** the zero-page variable whose `.label` line in the file head was clicked (it has no block of its own) */
  zpVar?: Addr | null;
  /** its comment lines above the `.label` line (Project.notes) and the comment at the end of it (Project.comments) */
  onZpNote?: (a: Addr, text: string) => void; onZpComment?: (a: Addr, text: string) => void;
  /** `$a` the low byte and `$a+1` the high byte of one 16-bit variable (true), or two variables (Project.zpPairs) */
  onZpPair?: (a: Addr, on: boolean) => void;
  /** the cursor's bank of a cartridge as 64 KB (spec 13.9b), for the heatmap and the graphics preview: its analysis,
   *  where it starts among the bank addresses, the cursor and selection in it, and the bank's number (null: no banks) */
  bank?: { A: AnalysisResult; base: Addr; cursor: Addr | null; sel: Sel | null; number: number | null };
  /** what runs of the program showed (Project.ran, spec 8.11j): leave it out for these bytes, or remove all of it */
  onRan?: { leaveOut: (range: { start: Addr; end: Addr }) => void; remove: () => void } | null;
}

/** what the preview shows enlarged (14.1) */
type ZoomKind = 'chars' | 'sprite';

const MARK_ID: Record<string, string> = { code: 'code', data: 'bytes', words: 'words', table: 'table', sprite: 'sprite', charset: 'charset', bitmap: 'bitmap', screen: 'screen', music: 'music', fill: 'fill' };

export function Inspector({ source, A, R, project, cursor, sel, colors, heatMode, setHeatMode, onNavigate, onSelect, onMark, onRename, onBlockComment, onClearOverride, onBankZone, onMerge, onMergeRange, onBlockSize, onRelocate, onUnrelocate, onViewOffset, onRemoveOffset, onToggleExcluded, onToggleBinary, onJunk, onFormat, onSprites, onSpriteColors, cycles, zpVar, onZpNote, onZpComment, onZpPair, bank, onPlayMusic, musicPlayer = 'vice', onAddToLibrary, onRan }: InspectorProps) {
  const words = asmWords(useAssembler());
  const B = bank ?? { A, base: 0, cursor, sel, number: null };
  const blk = cursor != null ? findBlock(A.blocks, cursor) : null;
  const fit = useUi(s => s.heatFit), setUi = useUi(s => s.set);
  const [view, setView] = useState<'auto' | GfxMode>('auto');
  const [mc, setMc] = useState(false);
  // an enlarged character or sprite the zoom's address went to in the listing (14.1), in another block or out of a
  // selection: the preview there shows it as Chars or Sprite with the same one enlarged, in the colours it had (`a`
  // with the bank's base)
  const carry = useRef<{ a: Addr; mc: boolean; kind: ZoomKind } | null>(null);
  useEffect(() => {
    const c = carry.current;
    if (c && blk && c.a >= blk.start && c.a < blk.end && blk.type !== (c.kind === 'sprite' ? 'sprite' : 'charset')) { setView(c.kind); setMc(c.mc); } else setView('auto');
  }, [blk?.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = sel && sel.multi ? sel : blk ? { start: blk.start, end: blk.end } : null;
  const autoMode: GfxMode | null = blk ? (blk.type === 'sprite' ? 'sprite' : blk.type === 'charset' ? 'chars' : blk.type === 'bitmap' ? 'bitmap' : null) : null;
  const mode = view === 'auto' ? autoMode : view;
  // a graphics block shown as what it is: multicolour as set for it (the listing's pictures draw it so too)
  // (an Assembler project's: its mark in the source says it, `source.onMc`)
  const blockMcOn = (!source || !!source.onMc) && !!blk && view === 'auto' && autoMode != null && (sel == null || !sel.multi || (sel.start === blk.start && sel.end === blk.end));
  const mcShown = blockMcOn && blk ? blockMc(A, blk) : mc;
  const setBlockMc = (b: Block, v: boolean | null) => { if (source?.onMc) source.onMc(b, v); else onFormat(b, { mc: v }); };
  // sprites in the colours the listing draws them in: a sprite block's own (set in its enlarged sprite), else the
  // Graphics tab's. One just picked is shown before the analysis has it (the palette is clicked through quickly)
  const tabColors = useUi(s => s.gfx.colors);
  const spriteBlock = !source && blockMcOn && blk?.type === 'sprite' ? blk : null;
  const [picked, setPicked] = useState<{ at: Addr; c: SpriteColors | null } | null>(null);
  const saved = spriteBlock?.props.colors ?? null;
  useEffect(() => { if (picked && (!spriteBlock || picked.at !== spriteBlock.start || sameSpriteColors(picked.c, saved))) setPicked(null); }, [spriteBlock?.start, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownColors = spriteBlock ? (picked && picked.at === spriteBlock.start ? picked.c : saved) : null;
  const spriteColors = ownColors ?? spriteColorsOf(tabColors, mcShown);
  const spritePal = spritePairColors(spriteColors, mcShown);
  const paintSprites = (c: SpriteColors | null) => { if (!spriteBlock || !onSpriteColors) return; setPicked({ at: spriteBlock.start, c }); onSpriteColors(spriteBlock, c); };
  // the character or sprite shown enlarged (14.1): its address in the preview's memory (B.A.mem), what it is and the
  // start of the block or selection whose preview it was picked in, and a count of the clicks that picked one (they
  // focus it). Another block, selection or mode closes it, but for one carried there (it waits for the view to become
  // Chars or Sprite)
  const [zoom, setZoom] = useState<{ a: Addr; kind: ZoomKind; at: Addr } | null>(null);
  const [zoomClicks, setZoomClicks] = useState(0);
  useEffect(() => {
    const c = carry.current;
    if (c && range && c.a >= range.start && c.a < range.end) { if (mode !== c.kind) return; carry.current = null; setZoom({ a: c.a - B.base, kind: c.kind, at: range.start }); return; }
    carry.current = null;
    setZoom(null);
  }, [range?.start, mode, B.base]); // eslint-disable-line react-hooks/exhaustive-deps
  const gfxEnd = range ? Math.max(range.end, range.start + (mode === 'bitmap' ? 8000 : mode === 'chars' ? 8 : 64)) : 0;
  const zoomKind = mode === 'chars' || mode === 'sprite' ? mode : null;
  const zStart = range ? range.start - B.base : 0;
  const nZoom = range && zoomKind ? (zoomKind === 'chars' ? charCount : spriteCount)(gfxEnd - range.start) : 0;
  // anywhere in memory, framed in the preview when it is one of its; only the kind picked here (nothing while one
  // carried from elsewhere waits for the view: a charset there would show a sprite as a character)
  const zoomed = zoomKind && range && zoom && zoom.kind === zoomKind && zoom.at === range.start ? zoom.a : null;
  const zoomPick = zoomed == null ? null : (zoomKind === 'sprite' ? spriteIndex : charIndex)(zoomed, zStart, nZoom);
  const pickZoom = (a: Addr) => { if (zoomKind && range) setZoom({ a, kind: zoomKind, at: range.start }); };
  // whose bytes a character or sprite outside the preview's is
  const zoomWhere = (() => {
    if (!zoomKind || zoomed == null || !range) return null;
    const a = zoomed + B.base;
    if (a >= range.start && a < range.end) return null;
    const side = `${a < range.start ? 'Before' : 'After'} this ${sel && sel.multi ? 'selection' : 'block'}`;
    const b = findBlock(A.blocks, a), name = b && R.labels.get(b.start)?.name;
    return !b ? `${side}: not loaded` : name ? `${side}: ${name} (${kindInfo(b.type).label})` : `${side}: ${kindInfo(b.type).label} at $${h4(b.start)}`;
  })();
  /** the zoom's address goes to its bytes; one in another block (or out of the selection) goes there enlarged */
  const zoomGo = (a: Addr) => {
    const abs = B.base + a;
    if (zoomKind && range && (abs < range.start || abs >= range.end) && findBlock(A.blocks, abs)) carry.current = { a: abs, mc: mcShown, kind: zoomKind };
    onNavigate(abs);
  };
  const groups = useMemo(() => { const g: Partial<Record<TypeGroup, number>> = {}; for (const [t, n] of Object.entries(A.stats.bytesByType)) { const k = groupOfType(+t); g[k] = (g[k] || 0) + n; } return g; }, [A]);
  const lb = blk ? R.labels.get(blk.start) : undefined;
  const [nameV, setNameV] = useState(''); const [cmtV, setCmtV] = useState('');
  useEffect(() => { setNameV(lb ? lb.name : ''); setCmtV(blk ? (project.blockComments[blk.start] || '') : ''); }, [blk?.start, lb?.name, project.blockComments]); // eslint-disable-line react-hooks/exhaustive-deps
  const TEXT_ID: Record<string, string> = { petscii: 'text', screen: 'textsc', 'petscii-mixed': 'textmix', 'screen-mixed': 'textscmix' };
  const markId = blk ? (isColourBlock(blk) ? 'colours' : blk.type === 'text' ? TEXT_ID[blk.props.enc ?? 'petscii'] ?? 'text' : MARK_ID[blk.type] || '') : '';
  const selFirst = sel && sel.multi ? findBlock(A.blocks, sel.start) : null;
  const selMark = sel && selFirst && selFirst.end < sel.end ? MARK_AS.find(m => m.id === markIdOf(selFirst)) : undefined;
  const music = blk && blk.type === 'music' ? A.music.find(m => m.start === blk.start) : null;
  // the characters the export writes in .text (textEncoding); RETURN and the PETSCII terminator get their own marks
  const te = blk && blk.type === 'text' ? textEncoding(blk.props.enc) : null;
  const textPreview = blk && te ? [...A.mem.subarray(blk.start, Math.min(blk.end, blk.start + 120))].map(b => b === 0x0d && te.kick.startsWith('petscii') ? '⏎' : te.char(b) ?? (b === 0 ? '·' : '░')).join('') : null;
  // (and those to where a view offset shows it, 10.4)
  const xin = blk ? refsShown(A, R.viewOffsets, blk.start).length : 0;
  // the view offset the listing shows the cursor's byte with, else one in the block
  const voff = cursor != null ? viewOffsetAt(R.viewOffsets, cursor) ?? (blk ? R.viewOffsets?.find(o => o.start < blk.end && blk.start < o.end) : undefined) : undefined;
  // a relocated block (8.1b): this one, where its bytes are loaded, or the one whose copy this block is in
  const loadedRl = blk?.type === 'reloc' ? relocLoadedAt(A, blk.start) : undefined, runRl = blk ? relocAt(A, blk.start) : undefined;
  return (
    <div className="inspector">
      {cycles && <CyclesSection path={cycles.path} R={R} onToggle={cycles.onToggle} onNavigate={onNavigate} />}
      <section className="insp-sec">
        <div className="sec-head"><span>Memory map{B.number != null ? ` · bank ${B.number}` : ''}</span>
          <HelpTip label="How to use the memory map">Click to jump, drag to select a range. The wheel zooms in and out, a right-drag moves the map. Each row is one 256-byte page. With Zoom to the loaded pages off the map shows all 64 KB.</HelpTip>
          <div className="seg" role="group" aria-label="Heatmap mode">{([['type', 'Type'], ['bytes', 'Bytes'], ['refs', 'Refs']] as const).map(([k, l]) => <button key={k} className={cx(heatMode === k && 'on')} aria-pressed={heatMode === k} onClick={() => setHeatMode(k)}>{l}</button>)}</div>
        </div>
        <Heatmap A={B.A} mode={heatMode} cursor={B.cursor} sel={B.sel} onNavigate={a => onNavigate(B.base + a)} onSelect={(s, e) => onSelect(B.base + s, B.base + e)} colors={colors} fit={fit} labels={R.labels} base={B.base} />
        <ul className="legend compact">{GROUP_ORDER.filter(g => groups[g]).map(g => <li key={g}><i style={{ background: `var(--g-${g})` }} />{GROUP_LABEL[g]}</li>)}</ul>
        <label className="check small" title="Off: the map shows all 64 KB"><input id="heat-fit" type="checkbox" checked={fit} onChange={e => setUi({ heatFit: e.target.checked })} /> Zoom to the loaded pages</label>
      </section>
      {source && blk ? (
        <section className="insp-sec insp-asm" style={kindStyle(blk.type)}>
          <div className="sec-head"><span>Block</span><span className="pill">{kindInfo(blk.type).label}</span></div>
          <dl className="kv">
            <dt>Range</dt><dd className="mono">${h4(blk.start)}–${h4(blk.end - 1)} <span className="muted">· {blk.end - blk.start} bytes</span></dd>
            {lb && <><dt>Label</dt><dd className="mono">{lb.name}</dd></>}
            <dt>Source</dt><dd>{(at => { const l = source.lineOf(at); return l ? <button className="linkish" title="Show the line in the Assembler" onClick={() => source.onShow(at)}>{l}</button> : <span className="muted">no line (not written by the sources)</span>; })(cursor != null && cursor >= blk.start && cursor < blk.end ? cursor : blk.start)}</dd>
            <dt>Refs in</dt><dd>{xin}</dd>
            {blk.type !== 'code' && <><dt>Seen as</dt><dd>{blk.reason || '—'}</dd></>}
          </dl>
          {source.typeRow?.(blk, { mc: mcShown, colors: blk.type === 'sprite' ? spritePal : PREVIEW_COLORS })}
          <p className="muted small">The program the sources make: what they write is code, except a block marked in them (// @block sprite … // @end, or Block… in the Assembler), which is what its mark says. It is changed in the sources.</p>
        </section>
      ) : zpVar != null ? <ZpSection a={zpVar} A={A} R={R} project={project} onRename={onRename} onNote={onZpNote} onComment={onZpComment} onPair={onZpPair} onNavigate={onNavigate} /> : blk ? (
        <section className="insp-sec">
          <div className="sec-head"><span>Block</span>{blk.user ? <span className="pill user">set by you</span> : <span className={cx('pill', blk.conf >= 0.85 ? 'hi' : blk.conf >= 0.6 ? 'mid' : 'lo')}>{blk.conf >= 0.85 ? 'high' : blk.conf >= 0.6 ? 'medium' : 'low'} confidence</span>}</div>
          <dl className="kv">
            <dt>Range</dt><dd className="mono">${h4(blk.start)}–${h4(blk.end - 1)} <span className="muted">· {blk.end - blk.start} bytes</span></dd>
            {loadedRl && <><dt>Runs at</dt><dd className="mono"><button className="linkish mono" title="Go to where it runs" onClick={() => onNavigate(loadedRl.to)}>${h4(loadedRl.to)}–${h4(loadedRl.to + loadedRl.end - loadedRl.start - 1)}</button></dd></>}
            {runRl && <><dt>Loaded at</dt><dd className="mono">${h4(loadAddress(A, blk.start))}–${h4(loadAddress(A, blk.end - 1))} <span className="muted">· in </span><button className="linkish mono" title="Go to the relocated block, where it is loaded" onClick={() => onNavigate(runRl.start)}>{R.labels.get(runRl.start)?.name ?? `$${h4(runRl.start)}`}</button></dd></>}
            {voff && <><dt>Shown at</dt><dd className="mono">${h4(voff.to + Math.max(blk.start, voff.start) - voff.start)}–${h4(voff.to + Math.min(blk.end, voff.end) - 1 - voff.start)} <span className="muted">· offset {shiftText(voff)}</span></dd></>}
            <dt>Why</dt><dd>{blk.reason || '—'}{lb?.why && !lb.user && <span className="why-name"><br />Named <span className="mono">{lb.name}</span> by what it does: {lb.why}</span>}</dd>
            {blk.props.custom && !blk.props.struct?.length && <><dt>Custom type</dt><dd>{blk.props.custom}</dd></>}
            {blk.props.struct?.length ? <><dt>Struct</dt><dd className="mono" aria-label="The struct's fields">{blk.props.custom ? `${blk.props.custom}: ` : ''}{structText(blk.props.struct)} <span className="muted">· {Math.floor((blk.end - blk.start) / structSize(blk.props.struct))} × {structSize(blk.props.struct)} bytes</span></dd></> : null}
            <dt>Refs in</dt><dd>{xin}</dd>
            <dt>Entropy</dt><dd className="mono">{blk.entropy.toFixed(2)} <span className="muted">bits/byte</span></dd>
          </dl>
          {(loadedRl || runRl) && <RelocNotice R={R} r={(loadedRl ?? runRl)!} inside={!loadedRl} onRelocate={onRelocate} onUnrelocate={onUnrelocate} />}
          {voff && <OffsetNotice o={voff} onViewOffset={onViewOffset} onRemoveOffset={onRemoveOffset} />}
          {!loadedRl && <label className="field"><span>Type</span>
            <select value={markId} onChange={e => e.target.value === 'auto' ? onClearOverride(blk) : onMark(e.target.value, { start: blk.start, end: blk.end })}>
              {MARK_AS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              {blk.type === 'lohi' && <option value="">Lo/Hi table (detected)</option>}
              {blk.type === 'basic' && <option value="">BASIC (detected)</option>}
              {blk.user && <option value="auto">Automatic (clear override)</option>}
            </select></label>}
          {/* the list is for the cursor's block alone: a selection that goes on past the block it starts in (over the label
              where that ends) is marked as that block's type here */}
          {!loadedRl && selMark && sel &&
            <button className="btn small" onClick={() => onMark(selMark.id)} title={`Mark $${h4(sel.start)}–$${h4(sel.end - 1)} as ${selMark.label}, over the blocks and labels in it`}>Mark the selection as {selMark.label}</button>}
          {FORMATTABLE.includes(blk.type) && <FormatFields blk={blk} defaultRow={blk.type === 'words' ? 1 : A.S.bytesPerRow} onFormat={onFormat} />}
          {blk.type === 'sprite' && <SpriteFields key={`${blk.start}-${blk.end}`} blk={blk} onSprites={onSprites} />}
          {isColourBlock(blk) && <ColourTablePlayer A={A} R={R} blk={blk} />}
          {onAddToLibrary && libraryTableKindOf(blk) && <div className="merge-row"><button className="btn small" onClick={() => onAddToLibrary(blk.start)}
            title={`Keep the ${isColourBlock(blk) ? 'colour table' : 'table'} in the library (the Library tab), for every project: it can be put in an Assembler project's source from there`}><Icon name="library" size={13} />Add to library</button></div>}
          {/* (what each does in its tip, not in a line under it: spec 14.1, Hjälptexterna) */}
          <label className="check" title={runRl ? `Written inside the ${words.pseudopc} of the relocated block: leave out the whole relocated block instead` : 'When off, the block stays in the source under #if and its bytes are left out'}><input type="checkbox" aria-label="Include in the build" disabled={!!runRl} checked={!project.excluded.includes(blk.start)} onChange={() => onToggleExcluded(blk.start)} /><span>Include in the build</span></label>
          <label className="check" title={`The export writes data/${lb ? lb.name : `block_${h4(blk.start)}`}.bin and the source loads it with .import binary`}><input type="checkbox" aria-label="Save as a binary file" checked={project.binary.includes(blk.start)} onChange={() => onToggleBinary(blk.start)} /><span>Save as a binary file</span></label>
          <div className="merge-row">
            {([['prev', 'Merge with previous'], ['next', 'Merge with next']] as const).map(([dir, label]) => { const m = mergeOverride(A, blk.start, dir); return (
              <button key={dir} className="btn small" disabled={!m} onClick={() => onMerge(dir, blk.start)}
                title={m ? `One ${kindInfo(m.into).label} block $${h4(m.override.start)}–$${h4(m.override.end - 1)} (with the ${kindInfo(m.other.type).label} block ${dir === 'prev' ? 'before' : 'after'} it)` : `No ${dir === 'prev' ? 'previous' : 'next'} block in this file`}>{label}</button>); })}
            <button className="btn small merge-range-btn" onClick={onMergeRange} title="Merge from this block to an end address into one block (M)">Merge range…</button>
            {blk.type !== 'basic' && !loadedRl && <button className="btn small merge-range-btn" onClick={() => onBlockSize(blk.start)} title="Set where this block starts and ends: the blocks next to it give or take the bytes (L)">Size…</button>}
            {!loadedRl && !runRl && <button className="btn small merge-range-btn" onClick={() => onRelocate({ start: blk.start, end: blk.end })} title="The program copies these bytes to another address and runs them there: read them where they run, written inside .pseudopc (R)">Relocate…</button>}
            {!loadedRl && !runRl && !voff && <button className="btn small merge-range-btn" onClick={() => onViewOffset({ start: blk.start, end: blk.end })} title="Show these bytes at another address in the listing, with the labels they have there; the .asm keeps them where they are loaded (O)">Show at…</button>}
            {!loadedRl && !runRl && <button className="btn small merge-range-btn" onClick={() => onJunk(range ?? { start: blk.start, end: blk.end })} title={`Mark a range as junk, from ${sel && sel.multi ? 'the selection' : 'this block'} to any end: left out of the listing, the source and the output (unlike Include in the build, nothing of it stays). The Junk list in the Explorer puts it back`}>Junk…</button>}
          </div>
          {blk.type === 'code' && A.mcfg && <MemoryFields A={A} blk={blk} cart={B.A.mcfg?.cart} onBankZone={onBankZone} />}
          <label className="field"><span>Label</span>
            <input className="mono" value={nameV} placeholder="(no label)" spellCheck={false} onChange={e => setNameV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') onRename(blk.start, nameV.trim()); }} onBlur={() => { if ((lb ? lb.name : '') !== nameV.trim()) onRename(blk.start, nameV.trim()); }} /></label>
          <label className="field"><span>Comment</span>
            <textarea rows={2} value={cmtV} placeholder="Shown above the block in the export" onChange={e => setCmtV(e.target.value)} onBlur={() => onBlockComment(blk.start, cmtV.trim())} /></label>
          {blk.type === 'code' && !blk.user && A.entryKind.get(blk.start) === 'guess' && <div className="notice small"><Icon name="hint" size={14} /> Nothing traced reaches this code; it decodes as a routine, so it is shown as code. <button className="linkish" onClick={() => onMark('bytes', { start: blk.start, end: blk.end })}>Mark as data</button></div>}
          {A.ran && onRan && <RanNotice A={A} blk={blk} onRan={onRan} />}
          {blk.hint === 'code' && <div className="notice small"><Icon name="hint" size={14} /> This data decodes as a plausible instruction sequence. <button className="linkish" onClick={() => onMark('code', { start: blk.start, end: blk.end })}>Mark as code</button></div>}
        </section>
      ) : <section className="insp-sec"><div className="empty small">Nothing loaded at the cursor.</div></section>}
      {blk && zpVar == null && (
        <section className="insp-sec">
          <div className="sec-head"><span>Preview</span>
            <div className="seg" role="group" aria-label="Preview as">{([['auto', 'Auto'], ['sprite', 'Sprite'], ['chars', 'Chars'], ['bitmap', 'Bitmap']] as const).map(([k, l]) => <button key={k} className={cx(view === k && 'on')} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
          </div>
          {mode && range ? (
            <>
              <div className="gfx-box"><GfxPreview mem={B.A.mem} start={range.start - B.base} end={gfxEnd - B.base} mode={mode} mc={mcShown} colors={mode === 'sprite' ? spritePal : undefined}
                pick={zoomPick} onPick={zoomKind ? i => { pickZoom(zStart + i * (zoomKind === 'sprite' ? 64 : 8)); setZoomClicks(c => c + 1); } : undefined} /></div>
              {blockMcOn && blk ? <div className="mc-row">
                <label className="check" title={source ? 'Said in the block\'s mark in the source (// @block … multicolor or hires): the editor\'s pictures, Graphics and Memory draw it so too' : 'Saved with the block: the listing\'s pictures draw it so too'}><input type="checkbox" checked={mcShown} onChange={e => setBlockMc(blk, e.target.checked)} /> Multicolor</label>
                {blk.props.mc != null ? <button className="linkish small" onClick={() => setBlockMc(blk, null)} title={`Draw it as the VIC registers say ($d01c for sprites, $d016 for a charset or bitmap)${source ? ': neither word in its mark' : ''}`}>as the VIC registers say</button>
                  : <span className="muted small">as the VIC registers say</span>}
              </div> : <label className="check"><input type="checkbox" checked={mc} onChange={e => setMc(e.target.checked)} /> Multicolor</label>}
              {(blockMcOn || (source && view === 'auto')) && blk && onAddToLibrary && libraryKindOf(blk.type) && <div className="merge-row"><button className="btn small" onClick={() => onAddToLibrary(blk.start)}
                title={`Keep a copy of the ${blk.type === 'sprite' ? 'sprites' : blk.type === 'bitmap' ? 'bitmap as a picture' : 'charset'} in the library (the Library tab), for every project, named after where it was found`}><Icon name="library" size={13} />Add to library</button></div>}
              {zoomKind && zoomed != null ? <GfxZoom kind={zoomKind} mem={B.A.mem} start={zStart} addr={zoomed} count={nZoom} mc={mcShown} focus={zoomClicks}
                colors={zoomKind === 'sprite' ? spritePal : undefined} paint={zoomKind === 'sprite' && spriteBlock && onSpriteColors ? { colors: spriteColors, own: !!ownColors, onChange: paintSprites } : undefined}
                where={zoomWhere} onPick={pickZoom} onClose={() => setZoom(null)} onGo={zoomGo} onDraw={source?.onDraw} />
                : zoomKind && <p className="muted small">Click a {zoomKind === 'sprite' ? 'sprite' : 'character'} to see it enlarged.</p>}
            </>
          ) : music ? (
            <>
              <dl className="kv">
                <dt>Init</dt><dd className="mono">${h4(music.init)}</dd>
                {music.songs && <><dt>Songs</dt><dd>{music.songs.length}, each started by a routine of the program's: <span className="mono">{music.songs.map(s => `$${h4(s.at)}`).join(' ')}</span>;
                  Mimir plays them with what those routines leave for play</dd></>}
                {music.commands && <><dt>Commands</dt><dd>the program calls it with a command in A: <span className="mono">A = ${h2(music.commands.play.a ?? 0)}</span> plays a frame,
                  {' '}{music.commands.songs.length === 1 ? 'one song' : `${music.commands.songs.length} songs`} (<span className="mono">{music.commands.songs.map(g => `$${h2(g.a ?? 0)}`).join(' ')}</span>);
                  Mimir calls it so</dd></>}
                {music.volume != null && <><dt>Volume</dt><dd>it never writes <span className="mono">$d418</span>: Mimir sets it to <span className="mono">${h2(music.volume)}</span> before init, as the program does</dd></>}
                {music.reads && <><dt>Outside</dt><dd>it uses {music.reads.length} byte{music.reads.length === 1 ? '' : 's'} outside the block, from <span className="mono">${h4(music.reads[0][0])}</span>:
                  Mimir puts them in place before init, as the program has them</dd></>}
                {music.initRegs && <><dt>Init gets</dt><dd><span className="mono">{(['a', 'x', 'y'] as const).filter(r => music.initRegs![r] != null).map(r => `${r.toUpperCase()} = $${h2(music.initRegs![r]!)}`).join(', ')}</span>
                  {' '}as the program gives it{music.initRegs.at != null && <> at <span className="mono">${h4(music.initRegs.at)}</span></>}; it plays with them</dd></>}
                <dt>Play</dt><dd className={music.digi && !music.play ? '' : 'mono'}>{music.digi && !music.play ? 'none: init starts the samples' : `$${h4(music.play)}`}</dd>
                {music.digi && <>
                  <dt>Samples</dt><dd>its {music.digi.nmi ? 'NMI' : 'IRQ'} at <span className="mono">${h4(music.digi.handler)}</span>, {music.digi.hz} a second, to <span className="mono">{music.digi.regs.map(r => `$${h4(r)}`).join(' ')}</span>
                    {music.digi.irq && <>, started by the program's IRQ at <span className="mono">${h4(music.digi.irq.handler)}</span></>}
                    {music.digi.loop && <>; init does not return: Mimir puts back what it left ({music.resume?.length ?? 0} bytes)</>}</dd>
                  {music.digi.parts.length > 0 && <><dt>Also</dt><dd className="mono small">{music.digi.parts.map(([s, e]) => `$${h4(s)}-$${h4(e - 1)}`).join(', ')}</dd></>}
                </>}
                <dt>SID regs</dt><dd>{music.sidRegs} written</dd><dt>Evidence</dt><dd>{music.why.join(', ')}</dd>
                <dt>Export</dt><dd className="mono small">music/music_{h4(music.start)}.sid (PSID v2) via LoadSid</dd>
              </dl>
              {onPlayMusic && <div className="merge-row"><button className="btn small" onClick={() => onPlayMusic(blk.start)}
                title={musicPlayer === 'mimir'
                  ? 'Mimir\'s own SID player plays the block\'s bytes (those the .sid holds) in a window of its own, as VICE would: in a C64 of Mimir\'s own, with a driver that calls init with the song and play each frame (a sample player\'s own interrupt, the routines Mimir puts next to a block), heard through Mimir\'s SID. The window has the songs, the three voices and the raster time of play. Settings → Toolchain picks Mimir, VICE or DeepSID'
                  : musicPlayer === 'deepsid'
                  ? 'DeepSID, the online SID player, plays the .sid the export writes, in a window of its own: its Load SID sends the file to DeepSID\'s server. Settings → Toolchain picks Mimir, VICE or DeepSID'
                  : music.digi && !music.play ? 'VICE plays the block\'s bytes with its samples and song: init with song $00 starts the interrupt that plays them, and nothing is called each frame. Settings → Toolchain picks Mimir, VICE or DeepSID'
                  : music.initRegs && (music.initRegs.x != null || music.initRegs.y != null) ? 'VICE plays the block\'s bytes with a routine next to them that gives init X and Y as the program does, the song in A, then play each frame from a raster interrupt. Settings → Toolchain picks Mimir, VICE or DeepSID'
                  : music.songs ? `VICE plays the block's bytes with a routine next to them that puts in place what the program's routine for song A leaves for play, then play each frame from a raster interrupt. ${music.songs.length > 1 ? `Keys 1-${Math.min(9, music.songs.length)} start the songs` : 'Key 1 starts it again'}. Settings → Toolchain picks Mimir, VICE or DeepSID`
                  : music.commands ? `VICE plays the block's bytes with routines next to them that call the player with song A's command, then with the frame's each frame from a raster interrupt, as the program does. ${music.commands.songs.length > 1 ? `Keys 1-${Math.min(9, music.commands.songs.length)} start the songs` : 'Key 1 starts it again'}. Settings → Toolchain picks Mimir, VICE or DeepSID`
                  : 'VICE plays the block\'s bytes (those the .sid holds): init with song $00, then play each frame from a raster interrupt. Keys 1-9 and 0 start songs $00-$09, + and - the next and the one before. Settings → Toolchain picks Mimir, VICE or DeepSID'}>
                Play in {musicPlayerName(musicPlayer ?? 'mimir')}</button>
                {onAddToLibrary && <button className="btn small" onClick={() => onAddToLibrary(blk.start)} title="Keep the tune as a .sid in the library (the Library tab), for every project, named after where it was found"><Icon name="library" size={13} />Add to library</button>}</div>}
            </>
          ) : textPreview ? <pre className="text-prev">{textPreview}</pre>
            : blk.type === 'code' ? <CodeSummary A={A} blk={blk} />
              : <p className="muted small">Pick Sprite, Chars or Bitmap to view these bytes as graphics. Useful for finding unreferenced graphics.</p>}
        </section>
      )}
    </div>
  );
}

/** A relocated block (spec 8.1b): where it is loaded and where it runs, and buttons to run it elsewhere or to stop
 *  relocating it. `inside`: the block shown is one where it runs. */
function RelocNotice({ R, r, inside, onRelocate, onUnrelocate }: { R: RenderResult; r: NonNullable<ReturnType<typeof relocAt>>; inside: boolean } & Pick<InspectorProps, 'onRelocate' | 'onUnrelocate'>) {
  const asm = useAssembler();
  const n = r.end - r.start, name = R.labels.get(r.start)?.name;
  const loaded = <span className="mono">${h4(r.start)}–${h4(r.end - 1)}</span>, runs = <span className="mono">${h4(r.to)}–${h4(r.to + n - 1)}</span>;
  const pc = <span className="mono">{asm === '64tass' ? `.logical $${h4(r.to)} … .here` : <>.pseudopc ${h4(r.to)} {'{ }'}</>}</span>;
  return (
    <div className="notice small reloc-notice">
      <Icon name="info" size={14} />
      <div>
        <p>{inside
          ? <>It runs here because the program copies the relocated block {name && <span className="mono">{name} </span>}({loaded}) to {runs}. The source writes it where those bytes are loaded, inside {pc}.</>
          : <>The program copies these bytes to {runs} and runs them there. The listing shows them where they run, and the source writes them here, inside {pc}.</>}</p>
        <div className="merge-row">
          <button className="btn small" onClick={() => onRelocate({ start: r.start, end: r.end })} title="Give another address it runs at (R)">Runs at…</button>
          <button className="btn small" onClick={() => onUnrelocate(r.start)} title="Read the bytes where they are loaded again; names and comments go back with them">Stop relocating</button>
        </div>
      </div>
    </div>
  );
}

/** What runs of the program showed about a block (spec 8.11j, Project.ran): the instructions in it that ran, code that
 *  only a run found, bytes a run only read; with buttons to leave the runs out of this block or out of the analysis. */
function RanNotice({ A, blk, onRan }: { A: AnalysisResult; blk: Block; onRan: NonNullable<InspectorProps['onRan']> }) {
  const at = A.ran!.at;
  let ran = 0, read = 0;
  for (let a = blk.start; a < blk.end; a++) {
    if (at[a] & RAN_START && A.insLen[a]) ran++;
    if (at[a] & RAN_READ) read++;
  }
  const roots = A.ran!.roots.filter(a => a >= blk.start && a < blk.end);
  if (!ran && !read) return null;
  const who = A.ran!.who;
  return (
    <div className="notice small ran-notice" aria-label="What a run showed">
      <Icon name="info" size={14} />
      <div>
        {roots.length > 0 && <p>Nothing traced reaches {roots.length === 1 ? <span className="mono">${h4(roots[0])}</span> : `${roots.length} places in it`}: {who} ran it, so it is code.</p>}
        {ran > 0 && <p>{ran} instruction{ran === 1 ? '' : 's'} in it ran in {who}{blk.type === 'code' ? '' : ', though it is not shown as code'}.</p>}
        {read > 0 && <p>{who[0].toUpperCase()}{who.slice(1)} only read {read === blk.end - blk.start ? (read === 1 ? 'its byte' : `all ${read} of its bytes`) : `${read} of its bytes`}{blk.type === 'code' ? '' : ', so no code path goes into them'}.</p>}
        <div className="merge-row">
          <button className="btn small" onClick={() => onRan.leaveOut({ start: blk.start, end: blk.end })} title="The analysis goes by these bytes alone: what the runs showed of them is out of it (the rest stays)">Leave out here</button>
          <button className="btn small" onClick={onRan.remove} title="The analysis goes by the bytes alone: what the runs showed is out of it everywhere">Remove the runs</button>
        </div>
      </div>
    </div>
  );
}

/** A view offset (spec 10.4): where the listing shows the bytes, and buttons to show them elsewhere or where they are
 *  loaded again. */
function OffsetNotice({ o, onViewOffset, onRemoveOffset }: { o: { start: Addr; end: Addr; to: Addr } } & Pick<InspectorProps, 'onViewOffset' | 'onRemoveOffset'>) {
  const n = o.end - o.start;
  return (
    <div className="notice small reloc-notice voff-notice">
      <Icon name="info" size={14} />
      <div>
        <p>The listing shows <span className="mono">${h4(o.start)}–${h4(o.end - 1)}</span> at <span className="mono">${h4(o.to)}–${h4(o.to + n - 1)}</span> (offset <span className="mono">{shiftText(o)}</span>), with the labels it has there. Only here: the .asm, the output and the round trip keep the bytes where they are loaded.</p>
        <div className="merge-row">
          <button className="btn small" onClick={() => onViewOffset({ start: o.start, end: o.end })} title="Show the bytes at another address (O)">Shown at…</button>
          <button className="btn small" onClick={() => onRemoveOffset(o.start)} title="Show the bytes where they are loaded again">Remove offset</button>
        </div>
      </div>
    </div>
  );
}

/** How many sprites a sprite block has, one after the other from its start (64 bytes each): a sprite pointer often shows
 *  only the first of them, so the rest are given here. The blocks after it give or take the bytes. */
function SpriteFields({ blk, onSprites }: { blk: Block; onSprites: InspectorProps['onSprites'] }) {
  const len = blk.end - blk.start, whole = Math.floor(len / 64), rest = len % 64;
  const [v, setV] = useState(String(whole));
  const n = /^\d+$/.test(v.trim()) ? parseInt(v, 10) : NaN;
  const ok = Number.isFinite(n) && n >= 1 && n <= 1024 && n * 64 !== len;
  const apply = () => { if (ok) onSprites(blk, n); };
  return (
    <div className="field sprite-count"><label htmlFor="insp-sprites">Sprites one after the other</label>
      <div className="field-row">
        <button type="button" className="btn small" aria-label="One sprite less" disabled={(rest ? whole : whole - 1) < 1} onClick={() => onSprites(blk, rest ? whole : whole - 1)}>−</button>
        <input id="insp-sprites" className="mono" value={v} inputMode="numeric" spellCheck={false} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') apply(); }} onBlur={apply} />
        <button type="button" className="btn small" aria-label="One sprite more" onClick={() => onSprites(blk, whole + 1)}>+</button>
      </div>
      <small className="muted">{whole} sprite{whole === 1 ? '' : 's'} of 64 bytes from ${h4(blk.start)}{rest ? `, and ${rest} byte${rest === 1 ? '' : 's'} more` : ''}. A sprite pointer often shows only the first sprite of an animation: give the number here (Enter), and the blocks after it give the bytes.</small>
    </div>
  );
}

/** what a code block runs with ($01, VIC bank): detected, or set by the user for the block */
/** How a data, table or word block writes its numbers: hex, decimal or binary (bits), or for words also as addresses
 *  (labels, the default), and how many go on a row. */
function FormatFields({ blk, defaultRow, onFormat }: { blk: Block; defaultRow: number; onFormat: InspectorProps['onFormat'] }) {
  const words = blk.type === 'words';
  const fmt = blk.props.fmt ?? (words ? null : 'hex');
  const opts: [NumberFormat | null, string, string][] = [
    ...(words ? [[null, 'Addr', 'Addresses: a label where a word points into the program (.word sub_1000)'] as [null, string, string]] : []),
    ['hex', 'Hex', words ? 'Hexadecimal numbers (.word $1234)' : 'Hexadecimal (.byte $12)'],
    ['dec', 'Dec', words ? 'Decimal numbers (.word 4660)' : 'Decimal (.byte 18)'],
    ['bin', 'Bin', words ? 'Binary, the bits of each word (.word %0001001000110100)' : 'Binary, the bits of each byte (.byte %00010010)'],
  ];
  const row = blk.props.row ?? defaultRow;
  const [text, setText] = useState(String(row));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(String(row)); setBad(false); }, [blk.start, row]);
  const take = (t = text) => {
    const n = Number(t.trim());
    if (!Number.isInteger(n) || n < 1 || n > 64) { setBad(true); return; }
    setBad(false);
    if (n !== row) onFormat(blk, { row: n === defaultRow ? null : n });
  };
  return (
    <div className="fmt-fields">
      <div className="field"><span>Format</span>
        <div className="seg fmt-seg" role="group" aria-label="Number format">
          {opts.map(([k, l, t]) => <button key={l} className={cx(fmt === k && 'on')} aria-pressed={fmt === k} title={t} onClick={() => { if (fmt !== k) onFormat(blk, { fmt: k }); }}>{l}</button>)}
        </div></div>
      <label className="field fmt-row" title={`1 to 64 ${words ? 'words' : 'bytes'} on a line of the source; ${defaultRow} is the default${words ? '' : ' (Settings → Assembler output)'}`}><span>{words ? 'Words per row' : 'Bytes per row'}</span>
        <input className={cx('mono', bad && 'bad')} value={text} inputMode="numeric" spellCheck={false} onChange={e => { setText(e.target.value); setBad(false); }} onBlur={() => take()}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); take(); }
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const n = Math.min(64, Math.max(1, (Number(text) || row) + (e.key === 'ArrowUp' ? 1 : -1))); setText(String(n)); take(String(n)); }
          }} /></label>
    </div>
  );
}

/** `cart`: the memory map of the block's bank (13.9b) */
function MemoryFields({ A, blk, cart, onBankZone }: { A: AnalysisResult; blk: Block; cart?: CartMode; onBankZone: InspectorProps['onBankZone'] }) {
  const m = { ...A.mcfg!, cart: cart ?? A.mcfg!.cart };
  const port = m.port[blk.start], vic = m.vic[blk.start];
  const fp = portsOf(m.forcedPort[blk.start]), fv = banksOf(m.forcedVic[blk.start]);
  const range = { start: blk.start, end: blk.end };
  const vicText = !vic || vic === ALL_BANKS ? 'unknown' : banksOf(vic).map(b => `${b} (${bankRange(b)})`).join(' or ');
  return <>
    <label className="field"><span>Memory ($01)</span>
      <select aria-label="Memory configuration ($01)" value={fp.length === 1 ? String(0x30 + fp[0]) : 'auto'} onChange={e => onBankZone(range, 'port', e.target.value === 'auto' ? null : +e.target.value)}>
        <option value="auto">{fp.length ? 'Detected (automatic)' : `Detected: ${describePorts(port, m.cart)}`}</option>
        {[7, 6, 5, 4, 3, 2, 1, 0].map(c => <option key={c} value={0x30 + c}>{portName(c)} · {portText(c, m.cart)}</option>)}
      </select></label>
    <label className="field"><span>VIC bank</span>
      <select aria-label="VIC bank" value={fv.length === 1 ? String(fv[0]) : 'auto'} onChange={e => onBankZone(range, 'vicBank', e.target.value === 'auto' ? null : +e.target.value)}>
        <option value="auto">{fv.length ? 'Detected (automatic)' : `Detected: ${vicText}`}</option>
        {[0, 1, 2, 3].map(b => <option key={b} value={b}>Bank {b} · {bankRange(b)}</option>)}
      </select></label>
  </>;
}

const ROLE: Record<string, string> = { entry: 'Program entry (SYS)', irq: 'IRQ handler', nmi: 'NMI handler', brk: 'BRK handler', sub: 'Subroutine', ptr: 'Jump-table target', user: 'Marked by you', guess: 'Unreached code' };

function CodeSummary({ A, blk }: { A: AnalysisResult; blk: Block }) {
  let n = 0, last: Addr | null = null;
  for (let p = blk.start; p < blk.end; p++) if (A.insLen[p]) { n++; last = p; }
  const kind = A.entryKind.get(blk.start);
  const callers = (A.xrefs.get(blk.start) || []).filter(x => x.kind === 'call').length;
  return (
    <dl className="kv">
      <dt>Role</dt><dd>{(kind && ROLE[kind]) || 'Code'}</dd><dt>Instructions</dt><dd>{n}</dd><dt>Callers</dt><dd>{callers}</dd>
      <dt>Ends with</dt><dd className="mono">{last != null ? OPC[A.mem[last]].mn : '—'}</dd>
    </dl>
  );
}

/** A zero-page variable (a `.label` line in the file head): its name, the code using it, and its comments, which the
 *  export writes above the `.label` line and at its end, as a block's comment goes above the block. */
function ZpSection({ a, A, R, project, onRename, onNote, onComment, onPair, onNavigate }: {
  a: Addr; A: AnalysisResult; R: RenderResult; project: Project; onRename: (a: Addr, name: string) => void;
  onNote?: (a: Addr, text: string) => void; onComment?: (a: Addr, text: string) => void; onPair?: (a: Addr, on: boolean) => void; onNavigate: (a: Addr) => void;
}) {
  const z = R.zp.get(a);
  const note = project.notes[a]?.text ?? '', eol = project.comments[a] ?? '';
  const [nameV, setNameV] = useState(z?.name ?? ''); const [noteV, setNoteV] = useState(note); const [eolV, setEolV] = useState(eol);
  useEffect(() => { setNameV(z?.name ?? ''); setNoteV(note); setEolV(eol); }, [a, z?.name, note, eol]);
  // a pointer's high byte ($fc for $fb) is <name>+1: its accesses belong to the variable too
  const refs = [...(A.xrefs.get(a) || []), ...(R.zp.get(a + 1)?.off ? A.xrefs.get(a + 1) || [] : [])].sort((x, y) => x.from - y.from);
  const first = refs[0];
  return (
    <section className="insp-sec" aria-label="Zero-page variable">
      <div className="sec-head"><span>Zero-page variable</span><span className="pill user">.label</span></div>
      <dl className="kv">
        <dt>Address</dt><dd className="mono">${h2(a)}{R.zp.get(a + 1)?.off ? <span className="muted"> · pointer (${h2(a)}/${h2(a + 1)})</span> : null}</dd>
        <dt>Refs</dt><dd>{refs.length}{first && <> · <button className="linkish mono" title="Go to the first access" onClick={() => onNavigate(first.from)}>${h4(first.from)}</button></>}</dd>
      </dl>
      <label className="field"><span>Name</span>
        <input className="mono" aria-label="Zero-page variable name" value={nameV} spellCheck={false} onChange={e => setNameV(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onRename(a, nameV.trim()); }} onBlur={() => { if ((z?.name ?? '') !== nameV.trim()) onRename(a, nameV.trim()); }} /></label>
      {onPair && zpPairable(a) && (
        <label className="check" title={`Off: $${h2(a + 1)} is a variable of its own${project.zpPairs?.[a] != null ? ' · set by you' : ''}`}>
          <input type="checkbox" aria-label="16-bit variable with the next byte" checked={R.zp.get(a + 1)?.off === 1} onChange={e => onPair(a, e.target.checked)} />
          <span>16-bit with ${h2(a + 1)}<small className="muted"> — ${h2(a)} is the low byte and ${h2(a + 1)} the high byte, written <span className="mono">{z?.name ?? `zp_${h2(a)}`}+1</span></small></span>
        </label>
      )}
      <label className="field"><span>Comment</span>
        <textarea rows={2} aria-label="Comment above the .label line" value={noteV} placeholder="Written above the .label line in the export" onChange={e => setNoteV(e.target.value)} onBlur={() => { if (noteV.trim() !== note.trim()) onNote?.(a, noteV.replace(/^(\s*\n)+/, '').trimEnd()); }} /></label>
      <label className="field"><span>End-of-line comment</span>
        <input aria-label="Comment at the end of the .label line" value={eolV} placeholder="After .label … = $xx" onChange={e => setEolV(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onComment?.(a, eolV.trim()); }} onBlur={() => onComment?.(a, eolV.trim())} /></label>
      <p className="muted small">In the listing: <kbd>;</kbd> comments the end of the .label line, <kbd>/</kbd> and <kbd>*</kbd> add a comment line or block above it, <kbd>N</kbd> renames.</p>
    </section>
  );
}
