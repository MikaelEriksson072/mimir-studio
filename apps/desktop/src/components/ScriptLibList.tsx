/* The library's scripts as a list (spec 10.3, Biblioteket), made as the macro and code libraries' list is (spec 10.8),
 * and the same list on the Scripts dashboard and beside a script's editor. The scripts are in the alphabet's order, a
 * group a letter with its count (the letters above the list go to theirs), each a row with its name, its language, the
 * day it was saved and what it is for (the comment its code starts with), tinted in its colour; one that fits the
 * program open has a green dot. The colours above the list show the scripts of one colour alone. A click opens a
 * script: what it is for, its code, when it was saved and its file, what it needs and has, its colour, and Add to the
 * project, Copy, Show in folder and Remove; a double-click adds it to the project, and so does the + its row shows under
 * the pointer. A right-click has the same as a menu. The search (the dashboard's, or the list's own beside the editor)
 * looks through the names, what they are for, their languages and their code. Which script is open and the colour shown
 * are the scripts store's (libOpen, libColor): one list in two places. */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { BOOKMARK_COLORS, CODE_LIB_LETTERS, codeLibGroups, codeTitle, isBookmarkColor, LANG_TITLE, type ScriptCode, type ScriptLang } from '@mimir/core';
import type { MenuItem } from '../lib/types';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { scriptAbout, scriptLibHit } from '../lib/scriptdash';
import { useScripts, type LibraryScript } from '../store/scripts';
import { useUi } from '../store/ui';
import { bookmarkCss } from './Bookmarks';
import { codeLibTime } from './CodeLibView';

/** a script's language: its word on the row (short beside the editor) and the class that colours it */
const kindOf = (code: ScriptCode | undefined, lang: ScriptLang): { text: string; short: string; cls: string } =>
  (code === 'py' ? { text: 'Python', short: 'Py', cls: 'py' } : code === 'js' ? { text: 'JavaScript', short: 'JS', cls: 'js' } : { text: LANG_TITLE[lang], short: lang === '64tass' ? '64tass' : 'Kick', cls: 'asm' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const colorName = (c: string) => (c.startsWith('#') ? c : c.charAt(0).toUpperCase() + c.slice(1));
const clVar = (c?: string) => (c && isBookmarkColor(c) ? ({ '--cl': bookmarkCss(c) }) as CSSProperties : undefined);

/** a script of the library as the list shows it: what it is for, and whether the search found it by its code alone */
export interface LibShown { l: LibraryScript; about: string; hit: 'text' | 'code' }
/** the scripts of the library `q` finds (by name, what they are for, language, or code: scriptLibHit) */
export function libraryMatching(library: readonly LibraryScript[], q: string): LibShown[] {
  const out: LibShown[] = [];
  for (const l of library) {
    const about = scriptAbout(l.source);
    const hit = q.trim() ? scriptLibHit(q, [l.name, about, kindOf(l.code, l.lang).text, codeTitle(l.code)], l.source) : 'text';
    if (hit) out.push({ l, about, hit });
  }
  return out;
}

export interface ScriptLibListProps {
  library: readonly LibraryScript[];
  /** the scripts that fit the program open (it has the names they need), by name: `naming`, the names adding one gives */
  fits: ReadonlyMap<string, { naming: string[] }>;
  /** the dashboard's search (the list is one of the dashboard's); missing: the list has its own search field */
  q?: string;
  /** the dashboard's: the rows have room for the language in full and what a script has (chips) */
  wide?: boolean;
  /** the dashboard's favourites: a star on each row */
  fav?: { on: (name: string) => boolean; set: (name: string, on: boolean) => void };
  /** a copy added to the project */
  onAdd: (l: LibraryScript) => void;
  /** out of the library (its file to the Recycle Bin) */
  onRemove: (name: string) => void;
  /** its colour in the list ('' none) */
  onColor: (name: string, color: string) => void;
  /** the library's folder of scripts shown in the file manager, a script's file picked there (missing: no folder) */
  onReveal?: (file?: string) => void;
  onCopy: (text: string, what?: string) => void;
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
}

export function ScriptLibList({ library, fits, q: dashQ, wide, fav, onAdd, onRemove, onColor, onReveal, onCopy, onMenu }: ScriptLibListProps) {
  const open = useScripts(s => s.libOpen), color = useScripts(s => s.libColor), setS = useScripts(s => s.set);
  const own = useUi(s => s.bmColors);
  const [ownQ, setOwnQ] = useState('');
  const q = dashQ ?? ownQ;
  const found = useMemo(() => libraryMatching(library, q), [library, q]);
  const colorOk = (c?: string) => !color || (color === 'none' ? !c : c === color);
  const groups = codeLibGroups(found.filter(f => colorOk(f.l.color)).map(f => ({ ...f, name: f.l.name, file: f.l.file ?? f.l.name })));
  // the colours the scripts have, those without first
  const colors = [...new Set(library.map(l => l.color ?? ''))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
  const letters = new Set(groups.map(g => g.letter));
  const groupRef = useRef<Record<string, HTMLDivElement | null>>({});
  const toggle = (name: string) => setS({ libOpen: open === name ? null : name });
  /** the colours a script can be given: none, the bookmarks' and the user's own (and its own, when it has another) */
  const palette = (l: LibraryScript) => [...new Set(['', ...BOOKMARK_COLORS, ...own.filter(Boolean), ...(l.color ? [l.color] : [])])];
  const menu = (l: LibraryScript, x: number, y: number) => onMenu(x, y, [
    { header: l.name },
    { label: 'Add to the project', icon: 'plus', run: () => onAdd(l) },
    { label: 'Copy the code', icon: 'copy', run: () => onCopy(l.source, `Copied the code of ${l.name}`) },
    { label: 'Colour', children: palette(l).map(c => ({ label: c ? colorName(c) : 'No colour', checked: (l.color ?? '') === c, run: () => onColor(l.name, c) })) },
    ...(onReveal ? [{ label: 'Show it in the folder', icon: 'folder' as const, run: () => onReveal(l.file) }] : []),
    { sep: true },
    { label: onReveal ? 'Remove from the library (to the Recycle Bin)' : 'Remove from the library', icon: 'trash', run: () => onRemove(l.name) },
  ]);

  const row = ({ l, about, hit }: LibShown) => {
    const on = open === l.name, fit = fits.get(l.name), k = kindOf(l.code, l.lang);
    const first = about || l.source.split('\n').find(x => x.trim())?.trim() || '';
    const tip = `${l.name} (${l.code ? codeTitle(l.code) : LANG_TITLE[l.lang]}), saved ${codeLibTime(l.saved)}${about ? `\n${about}` : ''}${l.needs?.length ? `\nIt needs ${l.needs.join(', ')}${fit ? `: this program has ${l.needs.length === 1 ? 'it' : 'them'}${fit.naming.length ? ` (${fit.naming.join(', ')} known from another project: adding the script names ${fit.naming.length === 1 ? 'it' : 'them'})` : ''}` : ''}` : ''}\nClick to see it, double-click to add it to the project`;
    return (
      <div key={l.name} role="listitem" data-row data-name={l.name} className={cx('cl-item slib-item', on && 'open', l.color && 'tinted')} style={clVar(l.color)}>
        <div className="slib-line">
          {fav && <button className={cx('icon-btn scr-fav', fav.on(l.name) && 'on')} aria-pressed={fav.on(l.name)} aria-label={`Favourite ${l.name} of the library`} onClick={() => fav.set(l.name, !fav.on(l.name))}
            title={fav.on(l.name) ? 'A favourite: it is in the Favourites list at the top too. Click to take it out of there' : 'Make it a favourite: it is listed in Favourites at the top too'}><Icon name="star" size={14} /></button>}
          <button className="cl-row" aria-expanded={on} title={tip} onClick={e => { if (e.detail < 2) toggle(l.name); }} onDoubleClick={() => onAdd(l)}
            onContextMenu={e => { e.preventDefault(); menu(l, e.clientX, e.clientY); }}>
            <span className="cl-name-row">
              <span className="cl-name">{l.name}</span>
              {l.safe && <Icon name="shield" size={12} className="scr-safe-ico" />}
              {fit && !wide && <span className="scr-fits-dot" aria-label="fits this program" />}
              {wide && <span className="slib-chips">
                {fit && <span className="scr-chip ok"><span className="scr-fits-dot" aria-label="fits this program" />fits this program</span>}
                {!fit && !!l.needs?.length && <span className="scr-chip" title="Names of a program its code uses: a program that has them is one it fits">needs {l.needs.join(', ')}</span>}
                {l.when === 'load' && <span className="scr-chip" title="Added to every program opened that it fits, and run there">runs after a load</span>}
                {l.when === 'build' && <span className="scr-chip">before Build &amp; Run</span>}
                {l.pads.length > 0 && <span className="scr-chip">{plural(l.pads.length, 'scratchpad')}</span>}
              </span>}
              <span className={cx('scr-kind', k.cls)}>{wide ? k.text : k.short}</span>
              <span className="cl-date mono">{codeLibTime(l.saved, true)}</span>
            </span>
            {first && <span className={cx('cl-desc', !about && 'muted')}>{first}</span>}
            {hit === 'code' && <span className="cl-hit small">found in the code</span>}
          </button>
          <button className="icon-btn slib-add" data-primary aria-label={`Add ${l.name} to the project`} title="Add a copy to this project (a double-click on the row does it too)" onClick={() => onAdd(l)}><Icon name="plus" size={13} /></button>
        </div>
        {on && <LibBody l={l} about={about} fit={fit} palette={palette(l)} onAdd={() => onAdd(l)} onRemove={() => onRemove(l.name)} onReveal={onReveal ? () => onReveal(l.file) : undefined}
          onCopy={() => onCopy(l.source, `Copied the code of ${l.name}`)} onColor={c => onColor(l.name, c)} />}
      </div>);
  };

  return (
    <div className={cx('slib', wide && 'wide')}>
      {dashQ === undefined && <div className="side-search slib-search"><Icon name="search" size={13} />
        <input value={ownQ} spellCheck={false} aria-label="Search the library" placeholder="Search names, descriptions, code" onChange={e => setOwnQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape' && ownQ) { e.stopPropagation(); setOwnQ(''); } }} />
        {ownQ && <button className="icon-btn cl-clear" aria-label="Clear the search of the library" title="Clear the search (Esc)" onClick={() => setOwnQ('')}><Icon name="x" size={12} /></button>}
      </div>}
      {colors.length > 1 && <div className="cl-colors" role="group" aria-label="Show the scripts of a colour">
        {colors.map(c => {
          const key = c || 'none';
          return <button key={key} type="button" className={cx('bm-sw', !c && 'none', color === key && 'on')} style={c ? ({ '--sw': bookmarkCss(c) }) as CSSProperties : undefined}
            aria-pressed={color === key} aria-label={c ? `Only the ${colorName(c)} scripts` : 'Only the scripts without a colour'}
            title={`${c ? 'Only the scripts in this colour' : 'Only the scripts without a colour'}${color === key ? ' (a click shows them all again)' : ''}`} onClick={() => setS({ libColor: color === key ? '' : key })} />;
        })}
        {color && <button type="button" className="linkish small" onClick={() => setS({ libColor: '' })}>All colours</button>}
      </div>}
      {groups.length > 0 && <div className="cl-letters" role="navigation" aria-label="Letters of the library">
        {CODE_LIB_LETTERS.filter(l => letters.has(l) || !'ÅÄÖ'.includes(l)).map(l => (
          <button key={l} type="button" disabled={!letters.has(l)} aria-label={`Go to ${l === '#' ? 'the names that start with no letter' : l}`}
            onClick={() => groupRef.current[l]?.scrollIntoView({ block: 'start' })}>{l}</button>))}
      </div>}
      <div className="slib-groups" role="list" aria-label="Library">
        {groups.map(g => (
          <div key={g.letter} className="cl-group" role="group" aria-label={g.letter} ref={el => { groupRef.current[g.letter] = el; }}>
            <div className="cl-letter" aria-hidden>{g.letter}<span className="lib-n">{g.items.length}</span></div>
            {g.items.map(row)}
          </div>))}
      </div>
      {!groups.length && <p className={wide ? 'scr-dash-none' : 'scr-lib-empty'}>No script of the library matches{q.trim() ? ` "${q.trim()}"` : ''}{color ? ' in that colour' : ''}.</p>}
    </div>
  );
}

/** What is said under the list, of the scripts that are in the library's folder and could not be read: their names are taken,
 *  and the list has only those that were read before, as they were then. */
export function LibraryUnread({ className }: { className: string }) {
  const unread = useScripts(s => s.libraryUnread), load = useScripts(s => s.loadLibrary);
  if (!unread.length) return null;
  return (
    <p className={className}>
      {unread.slice(0, 3).map(u => `${u.file} cannot be read: ${u.why}. `)}{unread.length > 3 && `Nor can ${unread.length - 3} more. `}
      <button type="button" className="linkish small" onClick={() => void load()}>Try again</button>
    </p>
  );
}

/** a script opened in the list: what it is for, its code, when it was saved and what it needs and has, its colour, and
 *  what to do with it */
function LibBody({ l, about, fit, palette, onAdd, onRemove, onReveal, onCopy, onColor }: { l: LibraryScript; about: string; fit?: { naming: string[] }; palette: string[];
  onAdd: () => void; onRemove: () => void; onReveal?: () => void; onCopy: () => void; onColor: (c: string) => void }) {
  const [all, setAll] = useState(false);
  const lines = l.source.replace(/\n+$/, '').split('\n'), long = lines.length > 14 && !all;
  const them = (n: number) => (n === 1 ? 'it' : 'them');
  return (
    <div className="cl-body">
      {about ? <div className="cl-text">{about}</div> : <div className="muted small">Its code starts with no comment: one written there says here what the script is for.</div>}
      <pre className="cl-code mono" aria-label={`The code of ${l.name}`}>{(long ? lines.slice(0, 14) : lines).join('\n')}</pre>
      {long && <button type="button" className="linkish small cl-more" onClick={() => setAll(true)}>All {lines.length} lines</button>}
      <div className="cl-meta small muted">
        <span>Saved {codeLibTime(l.saved)}</span>
        <span>{l.code ? codeTitle(l.code) : `Assembler (${LANG_TITLE[l.lang]})`}{l.file ? ` · ${l.file}` : ''}</span>
        {!!l.needs?.length && <span>Needs {l.needs.join(', ')}{fit ? `: this program has ${them(l.needs.length)}` : ''}</span>}
        {!!fit?.naming.length && <span>Adding it names {fit.naming.join(', ')} (known from another project)</span>}
        {l.pads.length > 0 && <span>Scratchpads: {l.pads.map(p => p.name).join(', ')}</span>}
        {l.when && <span>{l.when === 'load' ? 'Runs by itself after a load, in every program it fits' : 'Runs by itself before Build & Run'}</span>}
        {l.safe && <span>Safe mode: its runs write nothing into the program</span>}
        {l.machine === 'c64' && <span>Runs in the whole C64</span>}
      </div>
      <div className="slib-colors" role="group" aria-label={`The colour of ${l.name}`}>
        <span className="small muted">Colour</span>
        {palette.map(c => <button key={c || 'none'} type="button" className={cx('bm-sw', !c && 'none', (l.color ?? '') === c && 'on')} style={c ? ({ '--sw': bookmarkCss(c) }) as CSSProperties : undefined}
          aria-pressed={(l.color ?? '') === c} aria-label={c ? colorName(c) : 'No colour'} title={c ? `Show it in ${colorName(c)} in the list` : 'No colour'} onClick={() => onColor(c)} />)}
      </div>
      <div className="bm-actions">
        <button className="btn small primary" onClick={onAdd} title="Add a copy to this project (a double-click on its row does it too)"><Icon name="plus" size={12} />Add to the project</button>
        <button className="btn small" onClick={onCopy} title="Copy its code"><Icon name="copy" size={12} />Copy</button>
        {onReveal && <button className="btn small" onClick={onReveal} title="Show its file in the library's folder of scripts, in the file manager"><Icon name="folder" size={12} />Show in folder</button>}
        <span className="grow" />
        <button className="btn small" aria-label={`Remove ${l.name} from the library`} onClick={onRemove}
          title={onReveal ? 'Remove it from the library: its file goes to the Recycle Bin (the projects keep their copies)' : 'Remove it from the library (the projects keep their copies)'}><Icon name="trash" size={12} />Remove</button>
      </div>
    </div>
  );
}
