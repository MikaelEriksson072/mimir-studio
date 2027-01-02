/* The Scripts dashboard (spec 10.3, Dashboarden): what the Scripts tab shows before a script is opened, and what the
 * activity bar's Scripts button shows. Everything there is to do with scripts at a glance, as lists of a line a
 * script, each in the alphabet's order: the favourites (a star on a script's row puts it there), the project's scripts (what
 * each is for, how it stands, how it starts; Run, Edit, Save to library, Delete), the loops found in the program, the
 * library's scripts (as the macro and code libraries' list is: ScriptLibList.tsx), and the templates Mimir comes with, a folder each for JavaScript, Python and assembler at the top,
 * each template added with a click. Letters typed anywhere go to the search, which narrows every list and puts the
 * names that start with them first; the arrows pick a row and Enter opens or adds it. A list's heading folds it in, a
 * folder's opens it. The tiles at the top count and go to their list. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { codeTitle, cryptStepsText, cryptWhereText, h4, JS_TEMPLATES, LANG_TITLE, PY_TEMPLATES, SCRIPT_TEMPLATES, scriptEndText, scriptPatches, type CryptLoop, type Patch, type ScriptCheck, type ScriptCode, type ScriptLang, type ScriptTemplate, type UserScript } from '@mimir/core';
import type { MenuItem } from '../lib/types';
import { Icon } from '../lib/icons';
import { cx, store } from '../lib/util';
import { dashList, libFavKey, scriptAbout, scriptStatus } from '../lib/scriptdash';
import { useScripts, type LibraryScript, type ScriptRunKept, type TemplatesKind } from '../store/scripts';
import { libraryMatching, LibraryUnread, ScriptLibList } from './ScriptLibList';

/** the favourites among the library's scripts (kept by the app, as they are every project's). The templates have
 *  no star: a template is in its folder of templates and nowhere else */
const FAVS_KEY = 'kr.scriptFavs';
/** the lists folded in */
const FOLDED_KEY = 'kr.scriptDashFolded';
/** the folders of templates, in their order (at the top of the dashboard, and in the editor's list): the language,
 *  the folder's name, its word in the editor's narrow list, what its templates do. Which are open is the scripts
 *  store's (useScripts.tplOpen), the same on the dashboard and in the editor's list */
export const TEMPLATE_FOLDERS: readonly [TemplatesKind, string, string, string][] = [
  ['js', 'JavaScript templates', 'JavaScript', 'Decrypt a block, find the texts or a byte pattern, name a jump table, unpack, read the disk, pack, debug, make a disk, a tape or a cartridge …'],
  ['py', 'Python templates', 'Python', 'The JavaScript templates written in Python, one for one: their settings are names in capitals'],
  ['asm', 'Assembler templates', 'Assembler', 'Decryptions and encryptions the ways C64 games do them, in the project\'s assembler'],
];
export const templatesOf = (k: TemplatesKind): readonly ScriptTemplate[] => (k === 'py' ? PY_TEMPLATES : k === 'js' ? JS_TEMPLATES : SCRIPT_TEMPLATES);
type Fold = 'favs' | 'project' | 'found' | 'library';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** what a template's tooltip says: its line, and its comment up to the settings (what it does, where it was seen) */
export const templateTip = (t: ScriptTemplate) => {
  const lines = t.source.split('\n');
  const end = lines.findIndex((l, i) => i > 2 && /^\/\/ =+$/.test(l));
  const text = lines.slice(3, end > 0 ? end : 20).map(l => l.replace(/^\/\/ {0,2}/, ''));
  while (text.length && !text[text.length - 1].trim()) text.pop();
  return `${t.about}\n\n${text.join('\n')}`;
};

export interface ScriptsDashProps {
  scripts: readonly UserScript[];
  /** the language new 6510 scripts and templates are written in: the project's assembler's */
  lang: ScriptLang;
  /** each script checked as the project has its code: whether it can run, and what is wrong */
  checks: ReadonlyMap<string, ScriptCheck>;
  patches: readonly Patch[];
  runs: Readonly<Record<string, ScriptRunKept>>;
  running: string | null;
  library: readonly LibraryScript[];
  fits: ReadonlyMap<string, { naming: string[] }>;
  loops: readonly CryptLoop[];
  /** the scripting guide's button, as the editor's toolbar has it */
  guideButton: ReactNode;
  /** the script in its editor */
  onOpen: (id: string) => void;
  onRun: (id: string) => void;
  onStop: () => void;
  onRemove: (id: string) => void;
  /** whether the library has a script of the name already */
  libraryHas: (name: string) => boolean;
  onSaveToLibrary: (id: string) => void;
  /** a script of the project made a favourite, or no longer one (it is kept in the project) */
  onFav: (id: string, on: boolean) => void;
  onNew: () => void; onNewJs: () => void; onNewPy: () => void;
  onAdd: (l: LibraryScript) => void;
  /** a script out of the library (its file to the Recycle Bin): whether it is */
  onRemoveLibrary: (name: string) => Promise<boolean>;
  onColorLibrary: (name: string, color: string) => void;
  /** the library's folder of scripts shown in the file manager, a script's file picked there */
  onRevealLibrary?: (file?: string) => void;
  onAddTemplate: (t: ScriptTemplate) => void;
  onAddLoop: (l: CryptLoop) => void;
  onCopy: (text: string, what?: string) => void;
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** the language of a script as its row's badge says it */
const kindOf = (code: ScriptCode | undefined, lang: ScriptLang): { text: string; cls: string } =>
  (code === 'py' ? { text: 'Python', cls: 'py' } : code === 'js' ? { text: 'JavaScript', cls: 'js' } : { text: LANG_TITLE[lang], cls: 'asm' });
const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** where a key typed is somebody else's: a field that takes text, a menu, a window over the app */
const TYPED_ELSEWHERE = 'input, textarea, select, [contenteditable="true"], .monaco-editor, [role="dialog"], [role="menu"], [role="listbox"]';

export function ScriptsDash({ scripts, lang, checks, patches, runs, running, library, fits, loops, guideButton, onOpen, onRun, onStop, onRemove, libraryHas, onSaveToLibrary, onFav, onNew, onNewJs, onNewPy, onAdd, onRemoveLibrary, onColorLibrary, onRevealLibrary, onAddTemplate, onAddLoop, onCopy, onMenu }: ScriptsDashProps) {
  const [q, setQ] = useState('');
  const [favs, setFavsState] = useState<ReadonlySet<string>>(() => new Set(strings(store.get<unknown>(FAVS_KEY, [])).filter(k => k.startsWith('l:'))));
  const setFav = (key: string, on: boolean) => setFavsState(f => { const n = new Set(f); if (on) n.add(key); else n.delete(key); store.set(FAVS_KEY, [...n]); return n; });
  /** a script out of the library: its star goes with it */
  const dropLibrary = (name: string) => void onRemoveLibrary(name).then(gone => { if (gone) setFav(libFavKey(name), false); });
  const [folded, setFoldedState] = useState<ReadonlySet<string>>(() => new Set(strings(store.get<unknown>(FOLDED_KEY, []))));
  const fold = (k: Fold) => setFoldedState(f => { const n = new Set(f); if (!n.delete(k)) n.add(k); store.set(FOLDED_KEY, [...n]); return n; });
  const tplOpen = useScripts(s => s.tplOpen), setTplOpen = useScripts(s => s.setTplOpen);
  // (a list folded in, and a folder closed, show while something is typed: the search looks in every list)
  const shown = (k: Fold) => !!q.trim() || !folded.has(k);
  const tplShown = (k: TemplatesKind) => !!q.trim() || tplOpen.includes(k);
  const body = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null);
  const go = (k: Fold | 'templates') => {
    if (k !== 'templates' && folded.has(k)) fold(k);
    requestAnimationFrame(() => body.current?.querySelector(`#scr-dash-${k}`)?.scrollIntoView({ block: 'start' }));
  };

  // what each script is for, read from its code once
  const abouts = useMemo(() => new Map(scripts.map(s => [s.id, scriptAbout(s.source)])), [scripts]);
  const libAbouts = useMemo(() => new Map(library.map(l => [l.name, scriptAbout(l.source)])), [library]);

  // the lists, each in the alphabet's order (with something typed: the names that start with it first)
  const mineTexts = (s: UserScript) => [abouts.get(s.id), kindOf(s.code, s.lang).text];
  const libTexts = (l: LibraryScript) => [libAbouts.get(l.name), kindOf(l.code, l.lang).text];
  const mine = dashList(scripts, q, s => s.name, mineTexts);
  // (the library's list finds a script by its code too, as the macro and code libraries' list does)
  const libFound = useMemo(() => libraryMatching(library, q).length, [library, q]);
  const found = dashList(loops, q, l => cryptStepsText(l.steps), l => [l.text, '$' + h4(l.start)]);
  const tpl = (k: TemplatesKind) => dashList(templatesOf(k), q, t => t.title, t => [t.about, t.name]);

  // the favourites: the project's scripts with a star, and the library's scripts the app keeps one for
  type FavRow = { key: string; name: string; texts: (string | undefined)[]; row: () => ReactNode };
  const allFavs: FavRow[] = [
    ...scripts.filter(s => s.fav).map((s): FavRow => ({ key: `p:${s.id}`, name: s.name, texts: mineTexts(s), row: () => scriptRow(s, true) })),
    ...library.filter(l => favs.has(libFavKey(l.name))).map((l): FavRow => ({ key: libFavKey(l.name), name: l.name, texts: libTexts(l), row: () => libraryRow(l, true) })),
  ];
  const favRows = dashList(allFavs, q, f => f.name, f => f.texts);

  // the tiles: the project's scripts, what they changed, those that start by themselves, the library, the templates
  const bad = scripts.filter(s => checks.get(s.id)?.ok === false).length;
  const changed = scripts.map(s => scriptPatches(patches, s.id).filter(p => !p.off)).filter(ps => ps.length);
  const changedBytes = changed.reduce((n, ps) => n + ps.reduce((k, p) => k + p.bytes.length, 0), 0);
  const auto = scripts.filter(s => s.when).length, keyed = scripts.filter(s => s.key).length;
  const fitting = library.filter(l => fits.has(l.name)).length;
  const templates = SCRIPT_TEMPLATES.length + JS_TEMPLATES.length + PY_TEMPLATES.length;

  // the row the keys have picked, moved with the arrows, taken with Enter: while something is typed, the first row
  // whose name starts with it (the templates' folders are over the project's scripts), else the first row
  const [act, setAct] = useState(-1);
  const rows = () => [...(body.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
  useEffect(() => {
    const typed = q.trim().toLowerCase();
    setAct(!typed ? -1 : Math.max(0, rows().findIndex(r => (r.dataset.name ?? '').toLowerCase().startsWith(typed))));
  }, [q]);
  // (marked on the rows as they are drawn: a row does not know its place among all the lists')
  useEffect(() => { for (const [i, r] of rows().entries()) { if (i === act) r.dataset.act = '1'; else delete r.dataset.act; } });
  useEffect(() => { if (act >= 0) rows()[act]?.scrollIntoView({ block: 'nearest' }); if (act === 0 && body.current && q.trim()) body.current.scrollTop = 0; }, [act, q]);
  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const n = rows().length; if (!n) return;
      e.preventDefault();
      setAct(a => (e.key === 'ArrowDown' ? Math.min(n - 1, a + 1) : Math.max(0, a - 1)));
      return;
    }
    if (e.key === 'Enter' && (act >= 0 || q.trim())) { e.preventDefault(); rows()[Math.max(0, act)]?.querySelector<HTMLElement>('[data-primary]')?.click(); }
  };
  // letters typed anywhere on the dashboard go to the search (a field, a menu or a window over the app keeps its own)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest(TYPED_ELSEWHERE) || document.querySelector('.modal-back, .modal, .palette, [aria-modal="true"]')) return;
      e.preventDefault(); e.stopPropagation();
      setQ(v => v + e.key);
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /** what a row is, as an icon before its name: in the favourites, which have the project's scripts and the library's,
   *  and on a template's row, where it stands in the star's place */
  const lead = (icon: 'script' | 'bookmark' | 'doc', what: string) => <span className="scr-row-lead" title={what}><Icon name={icon} size={14} /></span>;
  /** the star of a row: on, the row is among the favourites too */
  const star = (on: boolean, what: string, set: (on: boolean) => void) => (
    <button className={cx('icon-btn scr-fav', on && 'on')} aria-pressed={on} aria-label={`Favourite ${what}`} onClick={e => { e.stopPropagation(); set(!on); }}
      title={on ? 'A favourite: it is in the Favourites list at the top too. Click to take it out of there' : 'Make it a favourite: it is listed in Favourites at the top too'}><Icon name="star" size={14} /></button>
  );

  /** a script of the project in a line */
  function scriptRow(sc: UserScript, inFavs = false): ReactNode {
    const c = checks.get(sc.id), kept = runs[sc.id], isRunning = running === sc.id;
    const st = scriptStatus(sc, c, kept, patches, isRunning), kind = kindOf(sc.code, sc.lang), about = abouts.get(sc.id);
    const hasChanges = scriptPatches(patches, sc.id).length > 0, printed = !isRunning ? kept?.run.prints?.find(l => l.trim()) : undefined;
    const inLibrary = libraryHas(sc.name);
    return (
      <div key={`p:${sc.id}`} role="listitem" data-row data-name={sc.name} className={cx('scr-row', `tone-${st.tone}`)} onClick={() => onOpen(sc.id)}
        title={`Open "${sc.name}" in its editor${about ? `\n${about}` : ''}${sc.safe ? '\nSafe mode: its runs write nothing into the program or its .asm' : ''}${kept ? `\nLast run ${timeOf(kept.at)}: ${scriptEndText(kept.run)}` : ''}${printed ? `\nIt printed first: ${printed}` : ''}`}>
        {star(!!sc.fav, sc.name, on => onFav(sc.id, on))}
        {inFavs && lead('script', 'A script of this project')}
        <span className="scr-row-name"><span className="scr-row-name-text">{sc.name}</span>{sc.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}</span>
        <span className={cx('scr-kind', kind.cls)}>{kind.text}</span>
        <span className={cx('scr-row-about', !about && 'none')}>{about || 'Its code starts with no comment: write one there, and it says here what the script is for.'}</span>
        <span className={cx('scr-row-status', `st-${st.tone}`)} role="status"><span className={cx('scr-dot', isRunning && 'scr-busy')} /><span className="scr-row-status-text">{st.text}</span></span>
        <span className="scr-chips">
          {sc.key && <span className="scr-chip" title={`${sc.key} runs it (Init → Starts)`}><kbd>{sc.key}</kbd></span>}
          {sc.when === 'load' && <span className="scr-chip" title="It runs by itself when a program has been loaded (Init → Starts)">after a load</span>}
          {sc.when === 'build' && <span className="scr-chip" title="It runs by itself on the built program before Build & Run starts it (Init → Starts)">before Build &amp; Run</span>}
          {sc.machine === 'c64' && <span className="scr-chip" title="It runs in the whole C64, with the KERNAL, the VIC and the disk drive (Init → Runs in)">whole C64</span>}
          {sc.pads.length > 0 && <span className="scr-chip" title={`Its scratchpads: ${sc.pads.map(p => p.name).join(', ')}`}>{plural(sc.pads.length, 'scratchpad')}</span>}
          {kept && <span className="scr-chip muted" title={`Its last run: ${scriptEndText(kept.run)}`}>ran {timeOf(kept.at)}</span>}
        </span>
        <span className="scr-row-actions" onClick={e => e.stopPropagation()}>
          {isRunning
            ? <button className="btn small" onClick={onStop} title="Stop the run"><Icon name="x" size={12} />Stop</button>
            : <button className="btn small primary" aria-label={`Run ${sc.name}`} disabled={!c?.ok || !!running} onClick={() => onRun(sc.id)}
              title={!c?.ok ? 'It does not check out: open it to fix it' : running ? 'A script is running' : sc.safe ? 'Run it in safe mode: nothing goes into the program; the row says what it would change' : 'Run it: what it changes in the program\'s bytes goes into the program'}><Icon name="play" size={12} />Run</button>}
          <button className="btn small" data-primary aria-label={`Edit ${sc.name}`} onClick={() => onOpen(sc.id)} title={`Open "${sc.name}" in its editor: its code, its debugger, its scratchpads and what its last run did`}>Edit</button>
          <button className="icon-btn" aria-label={`Save ${sc.name} to the library`} onClick={() => onSaveToLibrary(sc.id)}
            title={inLibrary ? 'Save the script in the library again, in place of the one of the same name there' : 'Save a copy of the script in the library, so that other projects can add it'}><Icon name="bookmark" size={14} /></button>
          <button className="icon-btn" aria-label={`Delete ${sc.name}`} onClick={() => onRemove(sc.id)}
            title={`Delete the script${hasChanges ? ', and take what it changed out of the program' : ''} (Ctrl+Z brings it back)`}><Icon name="x" size={14} /></button>
        </span>
      </div>
    );
  }

  /** a script of the library in a line */
  function libraryRow(l: LibraryScript, inFavs = false): ReactNode {
    const fit = fits.get(l.name), kind = kindOf(l.code, l.lang), about = libAbouts.get(l.name), key = libFavKey(l.name);
    return (
      <div key={key} role="listitem" data-row data-name={l.name} className={cx('scr-row add', fit && 'fits')} title={`${l.name} (${l.code ? codeTitle(l.code) : LANG_TITLE[l.lang]}), saved ${new Date(l.saved).toLocaleString()}${l.needs?.length ? `\nIt needs ${l.needs.join(', ')}${fit ? `: this program has ${l.needs.length === 1 ? 'it' : 'them'}${fit.naming.length ? ` (${fit.naming.join(', ')} known from another project: adding the script names ${fit.naming.length === 1 ? 'it' : 'them'})` : ''}` : ''}` : ''}\n\n${l.source.split('\n').slice(0, 12).join('\n')}`}>
        {star(favs.has(key), `${l.name} of the library`, on => setFav(key, on))}
        {inFavs && lead('bookmark', 'A script of the library')}
        <span className="scr-row-name"><span className="scr-row-name-text">{l.name}</span>{l.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}</span>
        <span className={cx('scr-kind', kind.cls)}>{kind.text}</span>
        <span className={cx('scr-row-about', !about && 'none')}>{about || 'Its code starts with no comment.'}</span>
        <span className="scr-chips">
          {fit && <span className="scr-chip ok"><span className="scr-fits-dot" aria-label="fits this program" />fits this program</span>}
          {!fit && !!l.needs?.length && <span className="scr-chip" title="Names of a program its code uses: a program that has them is one it fits">needs {l.needs.join(', ')}</span>}
          {l.when === 'load' && <span className="scr-chip" title="Added to every program opened that it fits, and run there">runs after a load</span>}
          {l.when === 'build' && <span className="scr-chip">before Build &amp; Run</span>}
          {l.pads.length > 0 && <span className="scr-chip">{plural(l.pads.length, 'scratchpad')}</span>}
        </span>
        <span className="scr-row-actions">
          <button className="btn small" data-primary aria-label={`Add ${l.name} to the project`} onClick={() => onAdd(l)} title="Add a copy to this project"><Icon name="plus" size={12} />Add</button>
          <button className="icon-btn" aria-label={`Remove ${l.name} from the library`} onClick={() => dropLibrary(l.name)} title="Remove it from the library (the projects keep their copies)"><Icon name="x" size={14} /></button>
        </span>
      </div>
    );
  }

  /** a template in a line (its language is its folder's). Added, its folder is open (in the editor's list too, where the
   *  copy is shown), also when the search had opened it */
  function templateRow(k: TemplatesKind, t: ScriptTemplate): ReactNode {
    const add = () => { setTplOpen(k, true); onAddTemplate(t); };
    return (
      <div key={t.name} role="listitem" data-row data-name={t.title} className="scr-row add" title={templateTip(t)}>
        {lead('doc', 'A template')}
        <span className="scr-row-name"><span className="scr-row-name-text">{t.title}</span>{t.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}</span>
        <span className="scr-row-about">{t.about}</span>
        <span className="scr-row-as mono" title={`A copy is named "${t.name}" in the project`}>{t.name}</span>
        <span className="scr-row-actions">
          <button className="btn small" data-primary aria-label={`Add the template ${t.title} to the project`} onClick={add} title={`Add a copy to this project, as "${t.name}": set its settings and run it`}><Icon name="plus" size={12} />Add</button>
        </span>
      </div>
    );
  }

  /** a list's heading: a click folds the list in or shows it again; `n of all` while something is typed */
  const heading = (k: Fold, title: string, n: number, all: number, tip: string, more?: ReactNode) => (
    <h3 className="scr-dash-h">
      <button className="scr-dash-fold" aria-expanded={shown(k)} aria-label={`Fold ${title}`} onClick={() => fold(k)} disabled={!!q.trim()}
        title={`${tip}\n${q.trim() ? 'While something is typed in the search every list is shown' : shown(k) ? 'Click to fold the list in' : 'Click to show the list'}`}><Icon name="chevron" size={12} className={cx('scr-dash-chev', shown(k) && 'open')} />{title}</button>
      <span className="scr-dash-n">{q.trim() ? `${n} of ${all}` : all}</span>{more}
    </h3>
  );

  return (
    <section className="scr-dash" aria-label="Scripts dashboard">
      <header className="scr-dash-head">
        <h2><Icon name="script" size={18} />Scripts</h2>
        <label className="scr-dash-filter" title="Search the scripts, the library and the templates by name, description and language (the library's scripts by their code too). Letters typed anywhere on the dashboard go here: the names that start with them come first. ↓ and ↑ pick a row, Enter opens it (a script of the project) or adds it (the library's, a template), Esc empties the search"><Icon name="search" size={13} />
          <input ref={search} type="search" aria-label="Search the scripts, the library and the templates" placeholder="Search: just type a name" value={q} onChange={e => setQ(e.target.value)} onKeyDown={onSearchKey} /></label>
        <span className="grow" />
        <div className="empty-actions scr-dash-new">
          <button className="btn primary" onClick={onNew} title={`New script: ${LANG_TITLE[lang]} code (the project's assembler's) that runs here in Mimir on the program's bytes`}><Icon name="plus" size={14} />New script</button>
          <button className="btn" onClick={onNewJs} aria-label="New JavaScript script" title="A script written in JavaScript: loops, arrays and strings over the program's memory, and the program's own 6510 routines called with cpu.call"><Icon name="plus" size={14} />JavaScript</button>
          <button className="btn" onClick={onNewPy} aria-label="New Python script" title="A script written in Python (3.15, it comes with Mimir): the same things a JavaScript script is given, with Python's lists, slices and standard library"><Icon name="plus" size={14} />Python</button>
          {guideButton}
        </div>
      </header>

      <div className="scr-dash-tiles" role="group" aria-label="Scripts in numbers">
        <Tile n={scripts.length} label="in the project" sub={!scripts.length ? 'none yet' : bad ? `${plural(bad, 'script')} with an error` : running ? 'one is running' : 'all check out'} tone={bad ? 'bad' : undefined} onClick={() => go('project')} />
        <Tile n={changedBytes} label={`byte${changedBytes === 1 ? '' : 's'} changed in the program`} sub={changed.length ? `by ${plural(changed.length, 'script')}` : 'by no script'} onClick={() => go('project')} />
        <Tile n={auto} label={`start${auto === 1 ? 's' : ''} by ${auto === 1 ? 'itself' : 'themselves'}`} sub={keyed ? `${keyed} with a key` : 'after a load or before Build & Run'} onClick={() => go('project')} />
        <Tile n={library.length} label="in the library" sub={fitting ? `${fitting} fit${fitting === 1 ? 's' : ''} this program` : 'for every project'} tone={fitting ? 'ok' : undefined} onClick={() => go('library')} />
        <Tile n={templates} label="templates" sub="JavaScript, Python, assembler" onClick={() => go('templates')} />
      </div>

      <div className="scr-dash-body" ref={body}>
        <section id="scr-dash-templates" className="scr-folders" aria-label="Script templates">
          {TEMPLATE_FOLDERS.map(([k, name, , about]) => {
            const all = templatesOf(k), list = tpl(k), open = tplShown(k), typed = !!q.trim();
            return (
              <div key={k} className={cx('scr-folder', open && 'open', typed && !list.length && 'none')}>
                <button className="scr-folder-h" aria-expanded={open} aria-label={name} onClick={() => setTplOpen(k, !open)} disabled={typed}
                  title={`${name}: ready scripts Mimir comes with, by name. A copy is added to the project, where its settings are set and it is run\n${typed ? 'While something is typed in the search every folder is open' : open ? 'Click to close the folder' : 'Click to open the folder'}`}>
                  <Icon name="chevron" size={12} className={cx('scr-dash-chev', open && 'open')} />
                  <Icon name="folder" size={15} className="scr-folder-ico" />
                  <span className="scr-folder-name">{name}</span>
                  <span className="scr-dash-n">{typed ? `${list.length} of ${all.length}` : all.length}</span>
                  <span className="scr-folder-about">{about}</span>
                </button>
                {open && <div className="scr-rows" role="list" aria-label={name}>{list.map(t => templateRow(k, t))}</div>}
              </div>
            );
          })}
        </section>

        {allFavs.length > 0 && <section id="scr-dash-favs" aria-label="Favourite scripts">
          {heading('favs', 'Favourites', favRows.length, allFavs.length, 'The scripts of the project and of the library with a star: the star on a row puts it here, and takes it out again')}
          {shown('favs') && !favRows.length && <p className="scr-dash-none">No favourite matches "{q}".</p>}
          {shown('favs') && <div className="scr-rows" role="list" aria-label="Favourites">{favRows.map(f => f.row())}</div>}
        </section>}

        <section id="scr-dash-project" aria-label="In this project">
          {heading('project', 'In this project', mine.length, scripts.length, 'The scripts of this project, by name')}
          {!scripts.length && <div className="scripts-empty scr-dash-empty">
            <Icon name="prompt" size={26} />
            <div><b>No scripts yet</b>
              <p>A script is {LANG_TITLE[lang]} code (the project's assembler's), JavaScript or Python that runs here in Mimir on the program's bytes. Use the program's labels, variables and tables in it, call its routines or paste its code (a decryption loop, say): what it changes in the program's bytes goes into the program and the source, while the script's own code stays out of the export and Build &amp; Run.</p>
              <p className="muted small">Make one with <b>New script</b>, add one from the library or start from a template (the folders at the top). Or select lines in the listing, right-click and pick <b>Program → New script from selection</b>. The <b>Guide</b> says it all, with examples to start from.</p></div>
          </div>}
          {shown('project') && scripts.length > 0 && !mine.length && <p className="scr-dash-none">No script of the project matches "{q}".</p>}
          {shown('project') && <div className="scr-rows" role="list" aria-label="Scripts in the project">{mine.map(s => scriptRow(s))}</div>}
        </section>

        {loops.length > 0 && <section id="scr-dash-found" aria-label="Found in the program">
          {heading('found', 'Found in the program', found.length, loops.length, 'Loops of the program that change bytes with a key and store them: decryption, most likely')}
          {shown('found') && <div className="scr-rows" role="list" aria-label="Loops found in the program">
            {found.map(l => (
              <div key={l.start} role="listitem" data-row data-name={cryptStepsText(l.steps)} className="scr-row add" title={`The loop at $${h4(l.start)}: ${l.text}\n${cryptWhereText(l)}`}>
                <span className="scr-row-lead"><Icon name="loop" size={14} /></span>
                <span className="scr-row-name"><span className="scr-row-name-text">{cryptStepsText(l.steps)}</span></span>
                <span className="scr-kind">${h4(l.start)}</span>
                <span className="scr-row-about">{l.text}</span>
                <span className="scr-row-actions">
                  <button className="btn small" data-primary aria-label={`Add a script for the loop at $${h4(l.start)}`} onClick={() => onAddLoop(l)}
                    title="Add a script that does what the loop does: the template for it with the loop's key (and its source and length, when the loop says them) filled in, the result in a scratchpad"><Icon name="plus" size={12} />Add a script for it</button>
                </span>
              </div>
            ))}
          </div>}
        </section>}

        <section id="scr-dash-library" aria-label="Library scripts">
          {heading('library', 'Library', libFound, library.length, 'Scripts kept by Mimir for every project, a group a letter as the macro and code libraries have them: Save to library puts one here. A click on a script opens it, a double-click adds it to the project', <><span className="grow" />
            {onRevealLibrary && <button className="icon-btn" aria-label="Show the library's folder of scripts" onClick={() => onRevealLibrary()}
              title="Show the library's folder of scripts in the file manager: a file a script (.asm, .js or .py), to share, to keep under version control or to write with another editor. A file put there shows here"><Icon name="folder" size={14} /></button>}</>)}
          {shown('library') && !library.length && <p className="scr-dash-none">Save to library (the bookmark on a script's row, or in its editor) keeps a script here for every project.</p>}
          {shown('library') && library.length > 0 && <ScriptLibList library={library} fits={fits} q={q} wide onAdd={onAdd} onReveal={onRevealLibrary} onCopy={onCopy} onMenu={onMenu}
            fav={{ on: n => favs.has(libFavKey(n)), set: (n, on) => setFav(libFavKey(n), on) }} onRemove={dropLibrary} onColor={onColorLibrary} />}
          {shown('library') && <LibraryUnread className="scr-dash-none" />}
        </section>

      </div>
    </section>
  );
}

/** a number of the dashboard with what it counts; a click goes to its list */
function Tile({ n, label, sub, tone, onClick }: { n: number; label: string; sub: string; tone?: 'bad' | 'ok'; onClick: () => void }) {
  return (
    <button type="button" className={cx('scr-tile', tone)} onClick={onClick}>
      <span className="scr-tile-n">{n.toLocaleString('en-US')}</span>
      <span className="scr-tile-text"><span className="scr-tile-label">{label}</span><span className="scr-tile-sub">{sub}</span></span>
    </button>
  );
}
