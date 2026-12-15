/* The Scripts dashboard (spec 10.3, Dashboarden): what the Scripts tab shows before a script is opened, and what the
 * activity bar's Scripts button shows. Everything there is to do with scripts at a glance, as cards: the project's
 * scripts (what each is for, how it stands, how it starts; Run, Edit, Save to library, Delete), the loops found in the
 * program, the library's scripts and the templates Mimir comes with, each added with a click. A filter narrows all of
 * them; the tiles at the top count them and go to their section. */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { codeTitle, cryptStepsText, cryptWhereText, h4, JS_TEMPLATES, LANG_TITLE, PY_TEMPLATES, SCRIPT_TEMPLATES, scriptEndText, scriptPatches, type CryptLoop, type Patch, type ScriptCheck, type ScriptCode, type ScriptLang, type ScriptTemplate, type UserScript } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, store } from '../lib/util';
import { dashMatch, scriptAbout, scriptStatus } from '../lib/scriptdash';
import type { LibraryScript, ScriptRunKept } from '../store/scripts';

/** which language's templates are shown (kept by the app; the editor's list of templates shows the same) */
export const TEMPLATES_TAB_KEY = 'kr.scriptTemplatesTab';
type TemplatesTab = 'asm' | 'js' | 'py';
const TEMPLATE_TABS: readonly [TemplatesTab, string, string, string][] = [
  ['asm', 'Assembler', 'Templates', 'Templates in assembler (Kick Assembler or 64tass, as the project\'s is): decryptions and encryptions the ways C64 games do them'],
  ['js', 'JavaScript', 'JavaScript templates', 'Templates in JavaScript: decrypt a block, find the texts, find a byte pattern, name a jump table, unpack run-length data, read the disk, call a routine with every value …'],
  ['py', 'Python', 'Python templates', 'Templates in Python: the same as the JavaScript ones, written as Python is'],
];
const templatesOf = (k: TemplatesTab): readonly ScriptTemplate[] => (k === 'py' ? PY_TEMPLATES : k === 'js' ? JS_TEMPLATES : SCRIPT_TEMPLATES);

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
  onSaveToLibrary: (id: string) => void;
  onNew: () => void; onNewJs: () => void; onNewPy: () => void;
  onAdd: (l: LibraryScript) => void;
  onRemoveLibrary: (name: string) => void;
  onRevealLibrary?: () => void;
  onAddTemplate: (t: ScriptTemplate) => void;
  onAddLoop: (l: CryptLoop) => void;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** the language of a script as its card's badge says it */
const kindOf = (code: ScriptCode | undefined, lang: ScriptLang): { text: string; cls: string } =>
  (code === 'py' ? { text: 'Python', cls: 'py' } : code === 'js' ? { text: 'JavaScript', cls: 'js' } : { text: LANG_TITLE[lang], cls: 'asm' });
const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function ScriptsDash({ scripts, lang, checks, patches, runs, running, library, fits, loops, guideButton, onOpen, onRun, onStop, onRemove, onSaveToLibrary, onNew, onNewJs, onNewPy, onAdd, onRemoveLibrary, onRevealLibrary, onAddTemplate, onAddLoop }: ScriptsDashProps) {
  const [q, setQ] = useState('');
  const [tplTab, setTplTabState] = useState<TemplatesTab>(() => { const k = store.get<string>(TEMPLATES_TAB_KEY, 'asm'); return k === 'js' || k === 'py' ? k : 'asm'; });
  const setTplTab = (k: TemplatesTab) => { store.set(TEMPLATES_TAB_KEY, k); setTplTabState(k); };
  const body = useRef<HTMLDivElement>(null);
  const go = (id: string) => body.current?.querySelector(`#${id}`)?.scrollIntoView({ block: 'start' });

  // what each script is for, read from its code once
  const abouts = useMemo(() => new Map(scripts.map(s => [s.id, scriptAbout(s.source)])), [scripts]);
  const libAbouts = useMemo(() => new Map(library.map(l => [l.name, scriptAbout(l.source)])), [library]);

  const mine = scripts.filter(s => dashMatch(q, s.name, abouts.get(s.id), kindOf(s.code, s.lang).text));
  // the library's scripts that fit this program first
  const lib = [...library].sort((a, b) => +fits.has(b.name) - +fits.has(a.name)).filter(l => dashMatch(q, l.name, libAbouts.get(l.name), kindOf(l.code, l.lang).text));
  const found = loops.filter(l => dashMatch(q, cryptStepsText(l.steps), l.text, '$' + h4(l.start)));
  const tpl = (k: TemplatesTab) => templatesOf(k).filter(t => dashMatch(q, t.title, t.about, t.name));
  const tplShown = tpl(tplTab);

  // the tiles: the project's scripts, what they changed, those that start by themselves, the library, the templates
  const bad = scripts.filter(s => checks.get(s.id)?.ok === false).length;
  const changed = scripts.map(s => scriptPatches(patches, s.id).filter(p => !p.off)).filter(ps => ps.length);
  const changedBytes = changed.reduce((n, ps) => n + ps.reduce((k, p) => k + p.bytes.length, 0), 0);
  const auto = scripts.filter(s => s.when).length, keyed = scripts.filter(s => s.key).length;
  const fitting = library.filter(l => fits.has(l.name)).length;
  const templates = SCRIPT_TEMPLATES.length + JS_TEMPLATES.length + PY_TEMPLATES.length;

  return (
    <section className="scr-dash" aria-label="Scripts dashboard">
      <header className="scr-dash-head">
        <h2><Icon name="script" size={18} />Scripts</h2>
        <label className="scr-dash-filter"><Icon name="search" size={13} />
          <input type="search" aria-label="Filter the scripts, the library and the templates" placeholder="Filter scripts, library and templates" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} /></label>
        <span className="grow" />
        <div className="empty-actions scr-dash-new">
          <button className="btn primary" onClick={onNew} title={`New script: ${LANG_TITLE[lang]} code (the project's assembler's) that runs here in Mimir on the program's bytes`}><Icon name="plus" size={14} />New script</button>
          <button className="btn" onClick={onNewJs} aria-label="New JavaScript script" title="A script written in JavaScript: loops, arrays and strings over the program's memory, and the program's own 6510 routines called with cpu.call"><Icon name="plus" size={14} />JavaScript</button>
          <button className="btn" onClick={onNewPy} aria-label="New Python script" title="A script written in Python (3.15, it comes with Mimir): the same things a JavaScript script is given, with Python's lists, slices and standard library"><Icon name="plus" size={14} />Python</button>
          {guideButton}
        </div>
      </header>

      <div className="scr-dash-tiles" role="group" aria-label="Scripts in numbers">
        <Tile n={scripts.length} label="in the project" sub={!scripts.length ? 'none yet' : bad ? `${plural(bad, 'script')} with an error` : running ? 'one is running' : 'all check out'} tone={bad ? 'bad' : undefined} onClick={() => go('scr-dash-project')} />
        <Tile n={changedBytes} label={`byte${changedBytes === 1 ? '' : 's'} changed in the program`} sub={changed.length ? `by ${plural(changed.length, 'script')}` : 'by no script'} onClick={() => go('scr-dash-project')} />
        <Tile n={auto} label={`start${auto === 1 ? 's' : ''} by ${auto === 1 ? 'itself' : 'themselves'}`} sub={keyed ? `${keyed} with a key` : 'after a load or before Build & Run'} onClick={() => go('scr-dash-project')} />
        <Tile n={library.length} label="in the library" sub={fitting ? `${fitting} fit${fitting === 1 ? 's' : ''} this program` : 'for every project'} tone={fitting ? 'ok' : undefined} onClick={() => go('scr-dash-library')} />
        <Tile n={templates} label="templates" sub="assembler, JavaScript, Python" onClick={() => go('scr-dash-templates')} />
      </div>

      <div className="scr-dash-body" ref={body}>
        <section id="scr-dash-project" aria-label="In this project">
          <h3 className="scr-dash-h">In this project<span className="scr-dash-n">{q ? `${mine.length} of ${scripts.length}` : scripts.length}</span></h3>
          {!scripts.length && <div className="scripts-empty scr-dash-empty">
            <Icon name="prompt" size={26} />
            <div><b>No scripts yet</b>
              <p>A script is {LANG_TITLE[lang]} code (the project's assembler's), JavaScript or Python that runs here in Mimir on the program's bytes. Use the program's labels, variables and tables in it, call its routines or paste its code (a decryption loop, say): what it changes in the program's bytes goes into the program and the source, while the script's own code stays out of the export and Build &amp; Run.</p>
              <p className="muted small">Make one with <b>New script</b>, add one from the library or start from a template below. Or select lines in the listing, right-click and pick <b>Program → New script from selection</b>. The <b>Guide</b> says it all, with examples to start from.</p></div>
          </div>}
          {scripts.length > 0 && !mine.length && <p className="scr-dash-none">No script of the project matches "{q}".</p>}
          <div className="scr-cards" role="list" aria-label="Scripts in the project">
            {mine.map(sc => {
              const c = checks.get(sc.id), kept = runs[sc.id], isRunning = running === sc.id;
              const st = scriptStatus(sc, c, kept, patches, isRunning), kind = kindOf(sc.code, sc.lang), about = abouts.get(sc.id);
              const hasChanges = scriptPatches(patches, sc.id).length > 0, printed = !isRunning ? kept?.run.prints?.find(l => l.trim()) : undefined;
              const inLibrary = library.some(l => l.name.toLowerCase() === sc.name.toLowerCase());
              return (
                <div key={sc.id} role="listitem" className={cx('scr-card', `tone-${st.tone}`)} onClick={() => onOpen(sc.id)}
                  title={`Open "${sc.name}" in its editor${sc.safe ? '\nSafe mode: its runs write nothing into the program or its .asm' : ''}${kept ? `\nLast run ${timeOf(kept.at)}: ${scriptEndText(kept.run)}` : ''}`}>
                  <div className="scr-card-head">
                    <Icon name="script" size={15} /><span className="scr-card-name">{sc.name}</span>
                    {sc.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}
                    <span className={cx('scr-kind', kind.cls)}>{kind.text}</span>
                  </div>
                  <p className={cx('scr-card-about', !about && 'none')}>{about || 'Its code starts with no comment: write one there, and it says here what the script is for.'}</p>
                  <div className={cx('scr-card-status', `st-${st.tone}`)} role="status"><span className={cx('scr-dot', isRunning && 'scr-busy')} /><span className="scr-card-status-text">{st.text}</span></div>
                  {printed && <div className="scr-card-print" title={`What the last run printed first:\n${printed}`}>{printed}</div>}
                  <div className="scr-chips">
                    {sc.key && <span className="scr-chip" title={`${sc.key} runs it (Init → Starts)`}><kbd>{sc.key}</kbd></span>}
                    {sc.when === 'load' && <span className="scr-chip" title="It runs by itself when a program has been loaded (Init → Starts)">after a load</span>}
                    {sc.when === 'build' && <span className="scr-chip" title="It runs by itself on the built program before Build & Run starts it (Init → Starts)">before Build &amp; Run</span>}
                    {sc.machine === 'c64' && <span className="scr-chip" title="It runs in the whole C64, with the KERNAL, the VIC and the disk drive (Init → Runs in)">whole C64</span>}
                    {sc.pads.length > 0 && <span className="scr-chip" title={`Its scratchpads: ${sc.pads.map(p => p.name).join(', ')}`}>{plural(sc.pads.length, 'scratchpad')}</span>}
                    {kept && <span className="scr-chip muted" title={`Its last run: ${scriptEndText(kept.run)}`}>ran {timeOf(kept.at)}</span>}
                  </div>
                  <div className="scr-card-actions" onClick={e => e.stopPropagation()}>
                    {isRunning
                      ? <button className="btn small" onClick={onStop} title="Stop the run"><Icon name="x" size={12} />Stop</button>
                      : <button className="btn small primary" aria-label={`Run ${sc.name}`} disabled={!c?.ok || !!running} onClick={() => onRun(sc.id)}
                        title={!c?.ok ? 'It does not check out: open it to fix it' : running ? 'A script is running' : sc.safe ? 'Run it in safe mode: nothing goes into the program; the card says what it would change' : 'Run it: what it changes in the program\'s bytes goes into the program'}><Icon name="play" size={12} />Run</button>}
                    <button className="btn small" aria-label={`Edit ${sc.name}`} onClick={() => onOpen(sc.id)} title={`Open "${sc.name}" in its editor: its code, its debugger, its scratchpads and what its last run did`}>Edit</button>
                    <span className="grow" />
                    <button className="icon-btn" aria-label={`Save ${sc.name} to the library`} onClick={() => onSaveToLibrary(sc.id)}
                      title={inLibrary ? 'Save the script in the library again, in place of the one of the same name there' : 'Save a copy of the script in the library, so that other projects can add it'}><Icon name="bookmark" size={14} /></button>
                    <button className="icon-btn" aria-label={`Delete ${sc.name}`} onClick={() => onRemove(sc.id)}
                      title={`Delete the script${hasChanges ? ', and take what it changed out of the program' : ''} (Ctrl+Z brings it back)`}><Icon name="x" size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {loops.length > 0 && <section id="scr-dash-found" aria-label="Found in the program">
          <h3 className="scr-dash-h" title="Loops of the program that change bytes with a key and store them: decryption, most likely">Found in the program<span className="scr-dash-n">{q ? `${found.length} of ${loops.length}` : loops.length}</span></h3>
          <div className="scr-cards" role="list" aria-label="Loops found in the program">
            {found.map(l => (
              <div key={l.start} role="listitem" className="scr-card add" title={`The loop at $${h4(l.start)}: ${l.text}\n${cryptWhereText(l)}`}>
                <div className="scr-card-head"><Icon name="loop" size={15} /><span className="scr-card-name">{cryptStepsText(l.steps)}</span><span className="scr-kind">${h4(l.start)}</span></div>
                <p className="scr-card-about">{l.text}</p>
                <div className="scr-card-actions">
                  <button className="btn small" aria-label={`Add a script for the loop at $${h4(l.start)}`} onClick={() => onAddLoop(l)}
                    title="Add a script that does what the loop does: the template for it with the loop's key (and its source and length, when the loop says them) filled in, the result in a scratchpad"><Icon name="plus" size={12} />Add a script for it</button>
                </div>
              </div>
            ))}
          </div>
        </section>}

        <section id="scr-dash-library" aria-label="Library scripts">
          <h3 className="scr-dash-h" title="Scripts kept by Mimir for every project: Save to library puts one here">Library<span className="scr-dash-n">{q ? `${lib.length} of ${library.length}` : library.length}</span><span className="grow" />
            {onRevealLibrary && <button className="icon-btn" aria-label="Show the library's folder of scripts" onClick={onRevealLibrary}
              title="Show the library's folder of scripts in the file manager: a file a script (.asm, .js or .py), to share, to keep under version control or to write with another editor. A file put there shows here"><Icon name="folder" size={14} /></button>}</h3>
          {!library.length && <p className="scr-dash-none">Save to library (the bookmark on a script's card, or in its editor) keeps a script here for every project.</p>}
          {library.length > 0 && !lib.length && <p className="scr-dash-none">No script of the library matches "{q}".</p>}
          <div className="scr-cards" role="list" aria-label="Library">
            {lib.map(l => {
              const fit = fits.get(l.name), kind = kindOf(l.code, l.lang), about = libAbouts.get(l.name);
              return (
                <div key={l.name} role="listitem" className={cx('scr-card add', fit && 'fits')} title={`${l.name} (${l.code ? codeTitle(l.code) : LANG_TITLE[l.lang]}), saved ${new Date(l.saved).toLocaleString()}${l.needs?.length ? `\nIt needs ${l.needs.join(', ')}${fit ? `: this program has ${l.needs.length === 1 ? 'it' : 'them'}${fit.naming.length ? ` (${fit.naming.join(', ')} known from another project: adding the script names ${fit.naming.length === 1 ? 'it' : 'them'})` : ''}` : ''}` : ''}\n\n${l.source.split('\n').slice(0, 12).join('\n')}`}>
                  <div className="scr-card-head"><Icon name="bookmark" size={15} /><span className="scr-card-name">{l.name}</span>
                    {l.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}<span className={cx('scr-kind', kind.cls)}>{kind.text}</span></div>
                  <p className={cx('scr-card-about', !about && 'none')}>{about || 'Its code starts with no comment.'}</p>
                  <div className="scr-chips">
                    {fit && <span className="scr-chip ok"><span className="scr-fits-dot" aria-label="fits this program" />fits this program</span>}
                    {!fit && !!l.needs?.length && <span className="scr-chip" title="Names of a program its code uses: a program that has them is one it fits">needs {l.needs.join(', ')}</span>}
                    {l.when === 'load' && <span className="scr-chip" title="Added to every program opened that it fits, and run there">runs after a load</span>}
                    {l.when === 'build' && <span className="scr-chip">before Build &amp; Run</span>}
                    {l.pads.length > 0 && <span className="scr-chip">{plural(l.pads.length, 'scratchpad')}</span>}
                  </div>
                  <div className="scr-card-actions">
                    <button className="btn small" aria-label={`Add ${l.name} to the project`} onClick={() => onAdd(l)} title="Add a copy to this project"><Icon name="plus" size={12} />Add to the project</button>
                    <span className="grow" />
                    <button className="icon-btn" aria-label={`Remove ${l.name} from the library`} onClick={() => onRemoveLibrary(l.name)} title="Remove it from the library (the projects keep their copies)"><Icon name="x" size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section id="scr-dash-templates" aria-label="Script templates">
          <h3 className="scr-dash-h" title="Ready scripts Mimir comes with: a copy is added to the project, where its settings are set and it is run">Templates
            <span className="scr-dash-tabs" role="tablist" aria-label="Templates in">
              {TEMPLATE_TABS.map(([k, name, , tip]) => <button key={k} role="tab" aria-selected={tplTab === k} aria-label={name} className={cx(tplTab === k && 'on')} onClick={() => setTplTab(k)} title={tip}>{name}<span className="scr-dash-n">{tpl(k).length}</span></button>)}
            </span></h3>
          {!tplShown.length && <p className="scr-dash-none">No {TEMPLATE_TABS.find(t => t[0] === tplTab)![1]} template matches "{q}".</p>}
          <div className="scr-cards" role="list" aria-label={TEMPLATE_TABS.find(t => t[0] === tplTab)![2]} id="scr-templates">
            {tplShown.map(t => (
              <div key={t.name} role="listitem" className="scr-card add" title={templateTip(t)}>
                <div className="scr-card-head"><Icon name="doc" size={15} /><span className="scr-card-name">{t.title}</span>{t.safe && <Icon name="shield" size={13} className="scr-safe-ico" />}</div>
                <p className="scr-card-about">{t.about}</p>
                <div className="scr-card-actions">
                  <button className="btn small" aria-label={`Add the template ${t.title} to the project`} onClick={() => onAddTemplate(t)} title={`Add a copy to this project, as "${t.name}": set its settings and run it`}><Icon name="plus" size={12} />Add to the project</button>
                  <span className="grow" /><span className="scr-card-as mono">{t.name}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

/** a number of the dashboard with what it counts; a click goes to its section */
function Tile({ n, label, sub, tone, onClick }: { n: number; label: string; sub: string; tone?: 'bad' | 'ok'; onClick: () => void }) {
  return (
    <button type="button" className={cx('scr-tile', tone)} onClick={onClick}>
      <span className="scr-tile-n">{n.toLocaleString('en-US')}</span>
      <span className="scr-tile-text"><span className="scr-tile-label">{label}</span><span className="scr-tile-sub">{sub}</span></span>
    </button>
  );
}
