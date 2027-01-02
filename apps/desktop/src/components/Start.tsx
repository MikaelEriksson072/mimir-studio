/* The start screen: go on with what was worked on last, start a new project, open one, work without a project as
 * before, start empty (Quick work), work with files, disks and tapes in the file manager (Disk tools: FileManager over
 * the start screen; a file opened in Mimir from it leaves the start screen), or write a program in the Assembler
 * (AssemblerView). A project is a folder of its own: its project file and what Mimir writes for it (the Kick Assembler source,
 * the build, the packed file) go there. New project asks first which kind it is to be, a Re-assembler, an Assembler
 * or a SidTracker project (NewProjectModal); its form for the first is the one "Create a project from this work" shows
 * too, and with other words the last one's. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { asmTemplate, cartFoundation, createProject, demoProject, deserializeProject, type Project, type ScriptLang, type SerializedProject, type ToolchainSettings } from '@mimir/core';
import { ASM_SETTINGS, asmProjectFile, joinPath, showInTabs, sourceElsewhere, sourceInNoProject, sourcesOpened } from '../lib/asmopen';
import { Icon, type IconName } from '../lib/icons';
import { mimirOpenGroups, mimirOpenText, pathsInFolder, type MimirOpenFile } from '../lib/openkind';
import { createTrackerProject } from '../lib/tracker-new';
import { cx, errorText } from '../lib/util';
import { forgetUnsavedWork, unsavedWork, unsavedWorkChanged, useProject, workChanged } from '../store/project';
import { useUi } from '../store/ui';
import { projectFileName, projectNameProblem } from '../../shared/projects';
import { asmGitIgnore } from '../../shared/git';
import type { GitVersion, ProjectCreateResult, ProjectStartInfo, RecentProject } from '../../shared/ipc';
import { Logo } from './Logo';
import { Modal } from './Modal';
import { AssemblerHome, NewFolderForm } from './AssemblerView';
import { typeMakes, type AsmProjectType } from './AsmProjectType';
import { FileManager } from './FileManager';
import { Toasts, useToasts } from './Toasts';
import { UltimateModal } from './UltimateModal';

const kr = window.kr;

/** what Quick work's empty work is called, until a file opened names it */
const QUICK_WORK = 'untitled';

/** when a project was opened, in a few words */
function when(ms: number): string {
  const d = new Date(ms), now = new Date();
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return days <= 0 ? `today ${time}` : days === 1 ? `yesterday ${time}` : days < 7 ? `${days} days ago` : d.toLocaleDateString();
}

/** What the note after a new project says about the git repository asked for with it ('' when none was), and whether
 *  making it went wrong (the project is there all the same). */
export function gitNote(r: ProjectCreateResult): { text: string; bad: boolean } {
  const g = r.git;
  if (!g) return { text: '', bad: false };
  if (!g.ok) return { text: `. The git repository was not made: ${g.message}`, bad: true };
  return { text: `, as a git repository${g.nested ? ` of its own inside the repository ${g.nested}` : ''} (the Git tab stages, commits and pushes)`, bad: false };
}

/** the folder's .gitignore leaves out what the Assembler's builds and Pack write (out, packed) too (asmGitIgnore);
 *  `existingOnly`: only in a .gitignore that is there (a folder that is a repository) */
export async function ignoreOut(dir: string, existingOnly = false): Promise<void> {
  if (!kr) return;
  const r = await kr.assemblerRead({ dir, path: '.gitignore' }).catch(() => null);
  if (!r && existingOnly) return;
  const next = asmGitIgnore(r?.text ?? '');
  if (next != null) await kr.assemblerWrite({ dir, path: '.gitignore', text: next }).catch(() => null);
}

interface NewProjectProps {
  /** the name it starts with */
  name: string;
  /** where its folder goes unless another is chosen */
  parent: string;
  /** what moves into it (creating a project from the work without one) */
  moving?: string[];
  /** a SidTracker project (spec 10.11): what goes in the folder, in its words */
  tracker?: boolean;
  submit: string;
  /** `git`: a git repository is made in the folder too */
  onCreate: (name: string, parent: string, git: boolean) => Promise<void>;
  onCancel: () => void;
  /** back to what was asked before the form (New project: the kind of project) */
  onBack?: () => void;
}

/** A project's name and the folder its own folder goes in. */
export function NewProjectForm({ name: name0, parent: parent0, moving, tracker, submit, onCreate, onCancel, onBack }: NewProjectProps) {
  const [name, setName] = useState(name0);
  const [parent, setParent] = useState(parent0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** a git repository in the folder too: the box as it was ticked last */
  const git = useUi(s => s.newProjectGit);
  /** the git found (undefined: still looking; null: none, and the box cannot be ticked) */
  const [gitFound, setGitFound] = useState<GitVersion | undefined>(kr ? undefined : null);
  useEffect(() => { let gone = false; kr?.gitVersion().then(v => { if (!gone) setGitFound(v); }, () => { if (!gone) setGitFound(null); }); return () => { gone = true; }; }, []);
  const withGit = git && !!gitFound;
  const problem = projectNameProblem(name);
  const n = name.trim();
  const change = async () => {
    try { const r = await kr?.projectParent(); if (r) setParent(r.dir); } catch (e) { setError(errorText(e)); }
  };
  const create = async (e?: FormEvent) => {
    e?.preventDefault();
    if (problem || busy) return;
    setBusy(true); setError(null);
    try { await onCreate(n, parent, withGit); } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <form className="new-project" onSubmit={create} aria-label={tracker ? 'New SidTracker project' : 'New project'}>
      <label className="field"><span>Name</span>
        <input autoFocus value={name} onChange={e => { setName(e.target.value); setError(null); }} placeholder={tracker ? 'my-songs' : 'my-demo'} spellCheck={false} className={cx(!!n && problem && 'bad')} aria-invalid={!!n && !!problem} />
      </label>
      <div className="field"><span>Folder it goes in</span>
        <div className="np-parent"><span className="mono" title={parent}>{parent}</span><button type="button" className="btn small" onClick={() => void change()}><Icon name="folder" size={13} />Change…</button></div>
      </div>
      <div className="np-where">
        {n && !problem && tracker
          ? <>Creates <span className="mono">{joinPath(parent, n)}</span> with <span className="mono">{projectFileName(n)}</span> in it, which has SidTracker&apos;s settings for this project. Each song is a file there (<span className="mono">.mtrk</span>), with its instruments and samples in it, and what you export starts there. Mimir saves it all as you work.</>
          : n && !problem
          ? <>Creates <span className="mono">{joinPath(parent, n)}</span> with <span className="mono">{projectFileName(n)}</span> in it. The Kick Assembler source, the build and the packed file go in <span className="mono">source</span>, <span className="mono">build</span> and <span className="mono">packed</span> there, and files you save start there. Mimir saves the project as you work.</>
          : <span className={cx(n && 'bad')}>{problem}</span>}
        {moving && moving.length > 0 && <div className="np-moving">Moves there: {moving.join(', ')}.</div>}
      </div>
      <label className={cx('check np-git', gitFound === null && 'off')} title={gitFound ? `${gitFound.path} (git ${gitFound.version})` : undefined}>
        <input type="checkbox" checked={withGit} disabled={!gitFound} onChange={e => useUi.getState().set({ newProjectGit: e.target.checked })} />
        <span>Create a git repository (.git) in the folder
          <small className="muted">{gitFound === null
            ? ' — git is not installed: Mimir found no git.exe on PATH or in Program Files (Git for Windows, git-scm.com)'
            : tracker ? <> — every version of the songs and the settings can be kept in it: a song is text, so what was changed can be read. The Git tab stages, commits and pushes.</>
            : <> — with a <span className="mono">.gitignore</span> that leaves out <span className="mono">build</span> and a <span className="mono">.gitattributes</span> that keeps C64 files binary. The Git tab stages, commits and pushes.</>}</small>
        </span>
      </label>
      {error && <div className="np-error" role="alert">{error}</div>}
      <div className="np-foot">{onBack && <button type="button" className="btn ghost" onClick={onBack}><Icon name="left" size={14} />Back</button>}<span className="grow" /><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="submit" className="btn primary" disabled={!!problem || busy}>{busy ? 'Creating…' : submit}</button></div>
    </form>
  );
}

interface NewProjectModalProps {
  /** where the project's folder goes unless another is chosen */
  parent: string;
  onReassembler: (name: string, parent: string, git: boolean) => Promise<void>;
  onAssembler: (name: string, parent: string, lang: ScriptLang, git: boolean, type: AsmProjectType) => Promise<void>;
  onTracker: (name: string, parent: string, git: boolean) => Promise<void>;
  onClose: () => void;
}

/** the kinds of project: a Re-assembler, an Assembler and a SidTracker project */
type ProjectKind = 'reasm' | 'asm' | 'tracker';
const kindOf = (r: { asm: boolean; tracker: boolean }): ProjectKind => (r.asm ? 'asm' : r.tracker ? 'tracker' : 'reasm');
/** a kind's icon, the class with its colour, and what a project of it is called */
const KINDS: Record<ProjectKind, { icon: IconName; css?: string; called?: string }> = { reasm: { icon: 'folder' }, asm: { icon: 'code', css: 'asm', called: 'Assembler project' }, tracker: { icon: 'music', css: 'tracker', called: 'SidTracker project' } };

/** New project: which kind of project it is to be, a Re-assembler, an Assembler or a SidTracker project (in their
 *  colours, as in the list of recent projects), then that kind's form, with Back to the question */
export function NewProjectModal({ parent, onReassembler, onAssembler, onTracker, onClose }: NewProjectModalProps) {
  const [step, setStep] = useState<'kind' | 'form'>('kind');
  /** the kind chosen: after Back it has the focus */
  const [kind, setKind] = useState<ProjectKind>('reasm');
  const choose = (k: ProjectKind) => { setKind(k); setStep('form'); };
  const form = { parent, submit: 'Create project', onCancel: onClose, onBack: () => setStep('kind') };
  return (
    <Modal title={step === 'kind' ? 'New project' : `New ${KINDS[kind].called ?? 'Re-assembler project'}`} onClose={onClose} className="np-modal">
      <div className="modal-body">
        {step === 'kind' ? <>
          <p className="np-lead">Which kind of project?</p>
          <div className="start-cards np-kinds">
            <button className="start-card" autoFocus={kind === 'reasm'} onClick={() => choose('reasm')} aria-label="Re-assembler project">
              <Icon name="folder" size={22} />
              <span className="sc-text"><span className="sc-name">Re-assembler</span><span className="sc-detail">Take an existing C64 program apart: open a PRG, a snapshot, a cartridge, a disk or a tape, and get source code that builds it again.</span></span>
            </button>
            <button className="start-card asm" autoFocus={kind === 'asm'} onClick={() => choose('asm')} aria-label="Assembler project">
              <Icon name="code" size={22} />
              <span className="sc-text"><span className="sc-name">Assembler</span><span className="sc-detail">Write a program of your own in Kick Assembler or 64tass: a folder of sources, checked as you type, built, run and debugged from Mimir.</span></span>
            </button>
            <button className="start-card tracker" autoFocus={kind === 'tracker'} onClick={() => choose('tracker')} aria-label="SidTracker project">
              <Icon name="music" size={22} />
              <span className="sc-text"><span className="sc-name">SidTracker</span><span className="sc-detail">Write SID music and play it live: a folder of songs, with their instruments and with SidTracker set as you have it for them.</span></span>
            </button>
          </div>
        </> : kind === 'asm' ? <NewFolderForm {...form} types onCreate={onAssembler} /> : <NewProjectForm key={kind} {...form} name="" tracker={kind === 'tracker'} onCreate={kind === 'tracker' ? onTracker : onReassembler} />}
      </div>
    </Modal>
  );
}

/** "Create a project from this work": the New project form in a dialog (`lead`: a line above it that says why it asks) */
export function CreateProjectModal({ title = 'Create a project from this work', lead, ...p }: Omit<NewProjectProps, 'parent' | 'onCancel' | 'onBack'> & { title?: string; lead?: string; onClose: () => void }) {
  const [parent, setParent] = useState<string | null>(null);
  useEffect(() => { kr?.projectStart().then(i => setParent(i.parent), () => setParent('')); }, []);
  return (
    <Modal title={title} onClose={p.onClose}>
      <div className="modal-body">
        {lead && <p className="np-lead">{lead}</p>}
        {parent == null ? <div className="muted">…</div> : <NewProjectForm {...p} parent={parent} onCancel={p.onClose} />}
      </div>
    </Modal>
  );
}

interface UnsavedWorkProps {
  /** the work without a project */
  name: string;
  /** what takes its place */
  what: string;
  /** the project that is open, which `what` leaves (saved as it is); null: the work open is the work without a project */
  left: string | null;
  /** the work's changes would go (else only the snapshots would) */
  work?: boolean;
  /** the names of the debugger's snapshots that are in no library: they go with the program `what` takes the place of */
  snaps?: readonly string[];
  /** the snapshots go with the Debug they are of, the program staying (Debug starts from `what`, a snapshot) */
  debug?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onClose: () => void;
}

/** "The work is not saved": work without a project, with changes that are in no project, about to be replaced, or a
 *  program whose debugger has snapshots that are in no library. Save puts the snapshots in the library and makes a
 *  project of the work first */
export function UnsavedWorkModal({ name, what, left, work = true, snaps = [], debug = false, onSave, onDiscard, onClose }: UnsavedWorkProps) {
  const n = snaps.length, names = n > 3 ? `${snaps.slice(0, 3).join(', ')} and ${n - 3} more` : n > 1 ? `${snaps.slice(0, -1).join(', ')} and ${snaps[n - 1]}` : snaps[0];
  return (
    <Modal title={!work ? (n === 1 ? 'The debugger\'s snapshot is not saved' : 'The debugger\'s snapshots are not saved') : left ? 'The work without a project is not saved' : 'The work is not saved'} onClose={onClose}>
      <div className="modal-body unsaved-work">
        {work && (left
          ? <p>The work without a project Mimir keeps, <b>{name}</b>, has changes that are in no project. Opening {what} leaves {left} (saved as it is) and makes it the work without a project instead: the changes would be gone.</p>
          : <p><b>{name}</b> is work without a project, and its changes are in no project. Opening {what} takes its place: the changes would be gone.</p>)}
        {n > 0 && <p className="unsaved-snaps">{n === 1 ? <>The debugger&apos;s snapshot <b>{names}</b> is</> : <>The debugger&apos;s {n} snapshots, <b>{names}</b>, are</>} in no library. {debug ? <>Debugging from {what} takes the place of the Debug {n === 1 ? 'it is of: it would be' : 'they are of: they would be'} gone.</> : <>Opening {what} takes the place of the program {n === 1 ? 'it is of: it would be' : 'they are of: they would be'} gone.</>}</p>}
        <p className="muted">{work
          ? `Save as a project puts the work in a folder of its own${n ? `, and the ${n === 1 ? 'snapshot' : 'snapshots'} in the library's Snapshots,` : ''} and ${what} opens after that.`
          : `Save to the library keeps ${n === 1 ? 'it' : 'them'} as ${n === 1 ? 'a file' : 'files'} of the library's Snapshots, to debug from again another day, and ${debug ? `Debug starts from ${what}` : `${what} opens`} after that.`}</p>
      </div>
      <div className="modal-foot"><span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn" onClick={onDiscard}>Do not save</button><button className="btn primary" autoFocus onClick={onSave}>{work ? 'Save as a project…' : 'Save to the library'}</button></div>
    </Modal>
  );
}

interface CloseUnsavedProps {
  /** the work without a project */
  name: string;
  onSave: () => void;
  onClose: () => void;
  onCancel: () => void;
}

/** Mimir is to close, and the work open is work without a project with changes that are in no project. Save makes a
 *  project of it first; without, Mimir keeps it for the next start as before */
export function CloseUnsavedModal({ name, onSave, onClose, onCancel }: CloseUnsavedProps) {
  return (
    <Modal title="Save the work before Mimir closes?" onClose={onCancel}>
      <div className="modal-body unsaved-work">
        <p><b>{name}</b> is work without a project, and its changes are in no project. Save as a project puts it in a folder of its own before Mimir closes.</p>
        <p className="muted">Close without saving: Mimir still keeps the work for the next start, but not in a folder of yours, and does not ask about these changes again.</p>
      </div>
      <div className="modal-foot"><span className="grow" /><button className="btn" onClick={onCancel}>Cancel</button><button className="btn" onClick={onClose}>Close without saving</button><button className="btn primary" autoFocus onClick={onSave}>Save as a project…</button></div>
    </Modal>
  );
}

/** Mimir is to close with a song in SidTracker that is in no file and could not be kept for the next start, or with a
 *  set that was recorded there and nothing was done with (`sound`) */
export function CloseSongModal({ what, why, sound, onSave, onClose, onCancel }: { what: string; why: string; sound?: boolean; onSave: () => void; onClose: () => void; onCancel: () => void }) {
  return (
    <Modal title={`Save the ${sound ? 'sound of the set' : 'song'} before Mimir closes?`} onClose={onCancel}>
      <div className="modal-body unsaved-work">
        {sound ? <p><b>{what}</b> in SidTracker is in no file, and is not kept for the next start. Closed without saving it is gone.</p>
          : <p><b>{what}</b> in SidTracker has changes that are not saved in a file, and Mimir could not keep them for the next start ({why}). Closed without saving they are gone.</p>}
      </div>
      <div className="modal-foot"><span className="grow" /><button className="btn" onClick={onCancel}>Cancel</button><button className="btn" onClick={onClose}>Close without saving</button><button className="btn primary" autoFocus onClick={onSave}>Save the {sound ? 'sound' : 'song'}…</button></div>
    </Modal>
  );
}

interface CloseNotSavedProps {
  /** the project, and its project file */
  name: string;
  file: string;
  /** why it was not saved */
  error: string;
  onRetry: () => void;
  onClose: () => void;
  onCancel: () => void;
}

/** Mimir is to close, and the project's last change could not be saved to its project file */
export function CloseNotSavedModal({ name, file, error, onRetry, onClose, onCancel }: CloseNotSavedProps) {
  return (
    <Modal title="The project is not saved" onClose={onCancel}>
      <div className="modal-body unsaved-work">
        <p>Mimir could not save <b>{name}</b> to <span className="mono">{file}</span>: {error}</p>
        <p className="muted">Closing now loses the changes made since it was saved last.</p>
      </div>
      <div className="modal-foot"><span className="grow" /><button className="btn" onClick={onCancel}>Cancel</button><button className="btn" onClick={onClose}>Close without saving</button><button className="btn primary" autoFocus onClick={onRetry}>Try again</button></div>
    </Modal>
  );
}

export interface StartScreenProps {
  /** go on with what was chosen earlier in this run (the window was reloaded): true when the window opens */
  resume: boolean;
  /** the store holds the work chosen: the workspace opens, saying `note`, and opens `files` (programs, disks and tapes
   *  opened in Mimir from Disk tools) */
  onStarted: (note?: string, files?: MimirOpenFile[]) => void;
}

export function StartScreen({ resume, onStarted }: StartScreenProps) {
  const [info, setInfo] = useState<ProjectStartInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  /** Disk tools: the file manager over the start screen, and the C64 Ultimate window it leads to */
  const [tools, setTools] = useState<'files' | 'ultimate' | null>(null);
  /** the C64 Ultimate's address for them, asked as Disk tools opens */
  const [toolchain, setToolchain] = useState<ToolchainSettings | null>(null);
  const { toasts, toast, dismiss } = useToasts();
  /** the Assembler (spec 10.7) in place of the start screen */
  const [assembling, setAssembling] = useState(false);
  const { enter } = useProject.getState();
  const settings = () => useProject.getState().present.settings;
  const [unsaved] = useState(unsavedWork);
  const showAtStart = useUi(s => s.startScreen);
  /** `go` waits (Quick work, or files opened from Disk tools: `what`): the work without a project it takes the place of
   *  has changes in no project ("The work is not saved"), and `saving`: "Save as a project…" was the answer */
  const [workAsk, setWorkAsk] = useState<{ kept: Project; what: string; go: (note?: string) => Promise<void>; saving: boolean } | null>(null);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const openProject = async (path?: string) => {
    if (!kr) return;
    const r = await kr.openProject(path ? { path } : {});
    if (!r) return;
    enter(r.project, r.home);
    onStarted(`Opened the project ${r.home.name} (${r.home.dir})`);
  };
  /** the work without a project the window kept (else the showcase demo, as on the first start) */
  const withoutProject = async () => {
    const kept = unsavedWork();
    enter(kept ?? demoProject(settings()), null, !!kept && unsavedWorkChanged());
    await kr?.workUnsaved();
    onStarted();
  };
  /** Quick work: an empty Mimir without a project (no files, no project folder, neither the work the window kept nor
   *  the demo). The window keeps one work without a project, so it is that from now on, as a file opened in its place
   *  would be. It starts with the window to itself: the side panel (Explorer, …), the bottom panel and the inspector
   *  folded in, each opened again as usual (the inspector's strip at the right edge, or Settings → General), and on
   *  the Listing tab, whichever tab was shown last (its empty view has Open PRG…) */
  const quickWork = async (note?: string) => {
    useUi.getState().set({ sidePanel: false, panelOpen: false, inspector: 'auto', tab: 'listing' });
    enter(createProject({ name: QUICK_WORK, files: [], settings: settings() }), null);
    await kr?.workUnsaved();
    onStarted(note);
  };
  /** SidTracker (spec 10.10) or Paint (10.12), straight to its tab: a song or a picture needs no project, so the work without a
   *  project the window kept stays as it is behind it (none: an empty one). `files`: what was opened from Disk tools */
  const straightTo = async (tab: 'tracker' | 'paint', files?: MimirOpenFile[]) => {
    const kept = unsavedWork();
    useUi.getState().set({ tab });
    enter(kept ?? createProject({ name: QUICK_WORK, files: [], settings: settings() }), null, !!kept && unsavedWorkChanged());
    await kr?.workUnsaved();
    onStarted(undefined, files);
  };
  /** `go`, asking first when the work without a project it takes the place of has changes that are in no project: the
   *  work open (a reloaded window, or back from it), else the one the window keeps (back from a project) */
  const inPlaceOfWork = (what: string, go: (note?: string) => Promise<void>) => {
    if (busy) return;
    const s = useProject.getState();
    const kept = s.home ? unsavedWork() : s.present;
    if (kept && (s.home ? unsavedWorkChanged() : workChanged(s))) setWorkAsk({ kept, what, go, saving: false });
    else void run(() => go());
  };
  /** "Save as a project…": the work without a project made a project in a folder of its own, then what waited */
  const saveThenGo = async (name: string, parent: string, git: boolean) => {
    if (!kr || !workAsk) return;
    const r = await kr.createProject({ name, parent, project: workAsk.kept, git });
    forgetUnsavedWork();
    setWorkAsk(null);
    await workAsk.go(`Created the project ${r.home.name} in ${r.home.dir}${gitNote(r).text}: the work without a project is saved there`);
  };
  const startQuickWork = () => inPlaceOfWork('Quick work', note => quickWork(note && `${note}. Quick work: open a PRG, a snapshot or a cartridge to start`));
  /** Disk tools: the file manager, with the C64 Ultimate's address in the settings */
  const openTools = async () => {
    if (!kr) return;
    setToolchain(await kr.getSettings());
    setTools('files');
  };
  const saveUltimate = async (host: string, password: string): Promise<boolean> => {
    if (!kr) return false;
    try { setToolchain(await kr.setSettings({ ultimateHost: host, ultimatePassword: password })); return true; } catch (e) { toast(`The address was not kept: ${errorText(e)}`, 'err'); return false; }
  };
  /** Open in Mimir from Disk tools: programs, disks and tapes in an empty work without a project, which the workspace
   *  opens them in as it starts; a project file as its project; sources with the Assembler project of their folder. What
   *  does not open is said here, and the start screen stays */
  const openFiles = (list: MimirOpenFile[]) => {
    const { sources, projects, programs, songs, pictures, problem } = mimirOpenGroups(list);
    if (problem) { toast(problem, 'warn'); return; }
    if (songs.length) { void run(() => straightTo('tracker', songs)); return; }
    if (pictures.length) { void run(() => straightTo('paint', pictures)); return; }
    if (programs.length) {
      // (all of the list: the workspace says what of it Mimir does not open)
      inPlaceOfWork(programs.length === 1 ? programs[0].name : `${programs[0].name} and ${programs.length - 1} more`, async note => {
        useUi.getState().set({ tab: 'listing' });
        enter(createProject({ name: QUICK_WORK, files: [], settings: settings() }), null);
        await kr?.workUnsaved();
        onStarted(note, list);
      });
      return;
    }
    for (const f of list.filter(x => x.kind.mode === 'none').slice(0, 3)) toast(mimirOpenText(f.name, f.kind), 'warn');
    if (projects.length) openProjectFile(projects[0]); else if (sources.length) void run(() => openSources(sources));
  };
  /** a project file of Disk tools': by its path when it is on this computer (its folder is the project's), else as work
   *  without a project */
  const openProjectFile = (f: MimirOpenFile) => {
    if (f.path) {
      const path = f.path;
      void run(async () => {
        const r = await kr!.files({ op: 'mimir', path });
        if (!r.ok) throw new Error(r.error);
        await openProject(r.path ?? path);
      });
      return;
    }
    let p: Project;
    try { p = deserializeProject(JSON.parse(new TextDecoder().decode(f.bytes)) as SerializedProject); } catch (e) { toast(`${f.name} is not a project file Mimir reads: ${errorText(e)}`, 'err'); return; }
    inPlaceOfWork(f.name, async note => {
      enter(p, null);
      await kr?.workUnsaved();
      onStarted(`${note ? `${note}. ` : ''}Opened project ${f.name} as work without a project: Save creates a project from it`);
    });
  };
  /** sources (or text files) of Disk tools' in the Assembler project of their folder (a folder without one becomes one),
   *  in its tabs */
  const openSources = async (list: MimirOpenFile[]) => {
    if (!kr) return;
    const first = list[0];
    if (!first.path) { toast(sourceElsewhere(first.name), 'warn'); return; }
    const r = await kr.files({ op: 'mimir', path: first.path });
    if (!r.ok) throw new Error(r.error);
    if (!r.asm) { toast(sourceInNoProject(first.name), 'warn'); return; }
    const rels = pathsInFolder(r.asm.dir, list.map(f => f.path));
    let file = r.asm.file, made = false;
    if (!file) {
      const f = await kr.assemblerOpen({ path: r.asm.dir });
      if (!f) return;
      ({ file, made } = await asmProjectFile(f, settings()));
    }
    const o = await kr.openProject({ path: file });
    if (!o) return;
    if (rels.length) showInTabs(o.home.dir, rels);
    useUi.getState().set({ tab: 'asm' });
    enter(o.project, o.home);
    onStarted(rels.length ? sourcesOpened(o.home, rels, made) : `Opened the project ${o.home.name} (${o.home.dir})`);
  };
  const create = async (name: string, parent: string, git: boolean) => {
    if (!kr) return;
    const project = createProject({ name, files: [], settings: settings() });
    const r = await kr.createProject({ name, parent, project, git });
    enter(project, r.home);
    onStarted(`Created the project ${r.home.name} in ${r.home.dir}${gitNote(r).text}: open a PRG, a snapshot or a cartridge to start`);
  };
  /** a new Assembler project (spec 10.7): its folder with the project file and, for a program, an empty main.asm, only its
   *  BASIC line and a start that returns; for a cartridge the sources of one that starts as it is (cartFoundation). And a
   *  repository, whose .gitignore leaves out what the builds write */
  const asmCreate = async (name: string, parent: string, lang: ScriptLang, git: boolean, type: AsmProjectType) => {
    if (!kr) return;
    const cart = type.type === 'cartridge' ? cartFoundation({ name, lang, profile: type.profile, home: type.home }) : null;
    const main = cart?.main ?? 'main.asm', files = cart?.files ?? [{ path: main, text: asmTemplate(lang, name) }];
    const project = createProject({ name, files: [], settings: { ...settings(), ...ASM_SETTINGS }, asm: { lang, main, ...(cart ? { cart: cart.cart } : {}) } });
    const r = await kr.createProject({ name, parent, project, git });
    for (const f of files) await kr.assemblerWrite({ dir: r.home.dir, path: f.path, text: f.text });
    if (r.git?.ok) await ignoreOut(r.home.dir);
    enter(project, r.home);
    const runs = `in ${useUi.getState().runIn === 'vice' ? 'VICE' : 'Mimir\'s C64'}`;
    onStarted(`Created the Assembler project ${r.home.name} in ${r.home.dir}${gitNote(r).text}: ${cart ? `${typeMakes(type)}. Run (F5) builds the cartridge and starts it ${runs}, and the tab Cartridge has what is in it` : `its main.asm is an empty program to write in, Run (F5) builds it and starts it ${runs}`}`);
  };
  /** a new SidTracker project (spec 10.11): its folder with the project file and a first song, in SidTracker's tab */
  const trackerCreate = async (name: string, parent: string, git: boolean) => {
    if (!kr) return;
    const { project, made, file } = await createTrackerProject(name, parent, git);
    useUi.getState().set({ tab: 'tracker' });
    enter(project, made.home);
    onStarted(`Created the SidTracker project ${made.home.name} in ${made.home.dir}${gitNote(made).text}: ${file} is its first song, and SidTracker's File menu makes more`);
  };
  /** a folder of sources opened as an Assembler project: the project in it (its project file), or one made of it, its
   *  project file written into the folder (written for the assembler its main file looks written for) */
  const asmOpen = async (path?: string) => {
    if (!kr) return;
    const f = await kr.assemblerOpen(path ? { path } : {});
    if (!f) return;
    const { file, made } = await asmProjectFile(f, settings());
    const r = await kr.openProject({ path: file });
    if (!r) return;
    enter(r.project, r.home);
    onStarted(made ? `${r.home.name} is an Assembler project now: ${projectFileName(r.home.name)} is written in its folder (${r.home.dir})` : `Opened the project ${r.home.name} (${r.home.dir})`);
  };
  const forget = async (r: RecentProject) => {
    if (!kr || !info) return;
    try { const recent = await kr.forgetProject({ file: r.file }); setInfo({ ...info, recent, last: info.last?.kind === 'project' && info.last.home.file === r.file ? null : info.last }); } catch (e) { setError(errorText(e)); }
  };

  // a project file double-clicked in Windows (13.10c) opens before anything else: the one Mimir was started with, or one
  // it is given while the start screen is up
  const openAsked = async (): Promise<boolean> => {
    const file = await kr?.projectAsked().catch(() => null);
    if (!file) return false;
    await openProject(file);
    return true;
  };
  const askedRef = useRef(openAsked);
  askedRef.current = openAsked;
  useEffect(() => kr?.onProjectAsk(() => { void askedRef.current().catch((e: unknown) => setError(errorText(e))); }), []);
  useEffect(() => {
    if (!kr) return;
    let gone = false;
    kr.projectStart().then(async i => {
      if (gone) return;
      try { if (await openAsked()) return; } catch (e) { setInfo(i); setError(errorText(e)); return; }
      if (resume && i.resume) {
        // a reloaded window goes on with what it worked on (the work without a project is what the store starts with)
        if (i.resume.kind === 'project') await openProject(i.resume.home.file).catch((e: unknown) => { setInfo(i); setError(errorText(e)); });
        else onStarted();
        return;
      }
      // the start screen turned off: straight on with what was worked on last (a project that is gone, or nothing to
      // go on with, still shows it)
      if (resume && !useUi.getState().startScreen) {
        const last = i.last;
        if (last?.kind === 'project' && last.exists) { await openProject(last.home.file).catch((e: unknown) => { setInfo(i); setError(errorText(e)); }); return; }
        if (last?.kind === 'unsaved') { await withoutProject(); return; }
      }
      setInfo(i);
    }, (e: unknown) => setError(errorText(e)));
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the first card has the focus: Enter goes on with it
  const last = info?.last;
  const lastProject = last?.kind === 'project' && last.exists ? last.home : null;
  /** the kind of the project to continue with: an Assembler project is orange and a SidTracker project violet, as those in
   *  the list (the re-assembler's keep the accent) */
  const lastKind = KINDS[last?.kind === 'project' && last.exists ? kindOf(last) : 'reasm'];
  const unsavedFirst = !lastProject && !!unsaved;
  const recent = (info?.recent ?? []).filter(r => r.file !== lastProject?.file);
  const unsavedText = unsaved ? (unsaved.files.length ? unsaved.files.map(f => f.name).slice(0, 3).join(', ') + (unsaved.files.length > 3 ? ` and ${unsaved.files.length - 3} more` : '') : 'no files') : '';

  // until it is known whether there is a start screen to show
  if (!info && !error) return <div className="boot">Opening…</div>;
  if (assembling) return <AssemblerHome onBack={() => setAssembling(false)} onCreate={asmCreate} onOpen={asmOpen} />;
  return (
    <div className="start">
      <div className="start-box">
        <div className="start-brand"><Logo size={44} /><div><h1>Mimir <span>Studio</span></h1><p>Re-assemble C64 programs into Kick Assembler projects</p></div></div>
        {info && <>
          {(lastProject || unsaved) && <div className="start-cards">
            {lastProject && <button className={cx('start-card primary', lastKind.css)} autoFocus disabled={busy} onClick={() => void run(() => openProject(lastProject.file))} aria-label={`Continue with the project ${lastProject.name}`}>
              <Icon name={lastKind.icon} size={22} />
              <span className="sc-text"><span className="sc-kind">{lastKind.called ? `Continue · ${lastKind.called}` : 'Continue'}</span><span className="sc-name">{lastProject.name}</span><span className="sc-detail mono" title={lastProject.dir}>{lastProject.dir}</span></span>
              <kbd>Enter</kbd>
            </button>}
            {unsaved && <button className={cx('start-card', unsavedFirst && 'primary')} autoFocus={unsavedFirst} disabled={busy} onClick={() => void run(withoutProject)} aria-label={unsavedFirst ? 'Continue with the work without a project' : 'Go on with the work without a project'}>
              <Icon name="doc" size={22} />
              <span className="sc-text"><span className="sc-kind">{unsavedFirst ? 'Continue · without a project' : 'Without a project'}</span><span className="sc-name">{unsaved.name}</span><span className="sc-detail">{unsavedText} · kept by Mimir, not in a folder of yours</span></span>
              {unsavedFirst && <kbd>Enter</kbd>}
            </button>}
          </div>}
          {last?.kind === 'project' && !last.exists && <div className="start-missing" role="status">The project you worked on last, {last.home.name}, is not in {last.home.dir} any more.</div>}
          <div className="start-actions">
            <button className={cx('btn', !lastProject && !unsaved && 'primary')} disabled={busy} onClick={() => setCreating(true)} title="A project in a folder of its own: a Re-assembler project, to take a C64 program apart, an Assembler project, to write one, or a SidTracker project, for songs"><Icon name="plus" size={14} />New project…</button>
            <button className="btn" disabled={busy} onClick={() => void run(() => openProject())}><Icon name="upload" size={14} />Open project…</button>
            {!unsaved && <button className="btn ghost" disabled={busy} onClick={() => void run(withoutProject)} title="Work as before: open PRG files right away, and create a project from the work when you want to keep it">Without a project</button>}
            <button className="btn ghost" disabled={busy} onClick={startQuickWork} title="An empty Mimir without a project: no files, no project folder, neither the demo nor the work kept from last time. It is the work without a project Mimir keeps from then on"><Icon name="play" size={14} />Quick work</button>
            <button className="btn ghost" disabled={busy} onClick={() => void run(openTools)} title="Mimir's file manager (Files): this computer and the C64 Ultimate side by side, disk images and tapes gone into as folders, files copied and moved, new disks, directory art, programs packed and unpacked, pictures converted"><Icon name="files" size={14} />Disk tools…</button>
            <button className="btn ghost start-asm" disabled={busy} onClick={() => setAssembling(true)} title="Write a C64 program in Kick Assembler or 64tass: an Assembler project, a folder of sources opened in Mimir's window with the files beside the code, checked as you type, built and started in VICE, debugged a step at a time in Mimir, the program shown in Graphics and Memory"><Icon name="code" size={14} />Assembler…</button>
            <button className="btn ghost" disabled={busy} onClick={() => void run(() => straightTo('tracker'))} title="Write SID music and play it live: patterns and clips, instruments drawn as curves with handles that can be changed while the song plays. It needs no project (New project… makes one for songs), and the song you had last is there again"><Icon name="music" size={14} />SidTracker</button>
            <button className="btn ghost" disabled={busy} onClick={() => void run(() => straightTo('paint'))} title="Draw for the C64: pictures in every mode, characters, sprites in layers and over the border, and animations of them. It needs no project, and the picture you had last is there again"><Icon name="brush" size={14} />Paint</button>
          </div>
          {recent.length > 0 && <section className="start-recent" aria-label="Recent projects">
            <h2>Recent projects</h2>
            <ul>
              {recent.map(r => <li key={r.file} className={cx('start-row', !r.exists && 'gone', KINDS[kindOf(r)].css)}>
                <button className="sr-open" disabled={busy || !r.exists} onClick={() => void run(() => openProject(r.file))} title={r.exists ? (KINDS[kindOf(r)].called ? `${r.asm ? 'An' : 'A'} ${KINDS[kindOf(r)].called}: ${r.file}` : r.file) : `${r.file} is not there any more`}>
                  <Icon name={KINDS[kindOf(r)].icon} size={15} /><span className="sr-name">{r.name}</span><span className="sr-dir mono">{r.exists ? r.dir : 'not found'}</span><span className="sr-when">{when(r.opened)}</span>
                </button>
                <button className="icon-btn" aria-label={`Take ${r.name} off the list`} title="Take it off the list (the folder stays as it is)" onClick={() => void forget(r)}><Icon name="x" size={13} /></button>
              </li>)}
            </ul>
          </section>}
          <p className="start-hint">Without a project you work as before (<b>Quick work</b> starts it empty), and Mimir keeps the work for the next start. <b>Save</b> (Ctrl+S) then creates a project and moves the work into its folder.</p>
          <label className="check start-toggle">
            <input type="checkbox" checked={showAtStart} onChange={e => useUi.getState().set({ startScreen: e.target.checked })} />
            <span>Show this window when Mimir starts{!showAtStart && <small className="muted"> — Mimir goes on with what you worked on last; Settings → General turns it on again</small>}</span>
          </label>
        </>}
        {error && <div className="np-error" role="alert">{error}</div>}
      </div>
      {creating && info && <NewProjectModal parent={info.parent} onReassembler={create} onAssembler={asmCreate} onTracker={trackerCreate} onClose={() => setCreating(false)} />}
      {tools === 'files' && <FileManager host={toolchain?.ultimateHost ?? ''} password={toolchain?.ultimatePassword ?? ''} onAddress={saveUltimate} toast={toast}
        onOpen={openFiles} onUltimate={() => setTools('ultimate')} onClose={() => setTools(t => (t === 'files' ? null : t))} />}
      {tools === 'ultimate' && <UltimateModal host={toolchain?.ultimateHost ?? ''} password={toolchain?.ultimatePassword ?? ''} onAddress={saveUltimate} toast={toast}
        onRun={null} runWhat="No program is open to build" disk={null} disks={[]} diskAt={-1} onPutDisk={() => undefined} onMountDisks={null} near={null} files={[]}
        onOpen={(name, prg) => { setTools(null); openFiles([{ name, bytes: prg, kind: { mode: 'analyse', as: 'prg' }, path: null }]); }} onShow={null} onClose={() => setTools('files')} />}
      {workAsk && !workAsk.saving && <UnsavedWorkModal name={workAsk.kept.name} what={workAsk.what} left={null}
        onSave={() => setWorkAsk({ ...workAsk, saving: true })} onDiscard={() => { setWorkAsk(null); void run(() => workAsk.go()); }} onClose={() => setWorkAsk(null)} />}
      {workAsk?.saving && <CreateProjectModal title="Create a project from the work without a project" name={workAsk.kept.name}
        moving={['the work without a project (its files, labels, comments, bookmarks and patches)']} submit={`Create project, then open ${workAsk.what}`} onCreate={saveThenGo} onClose={() => setWorkAsk(null)} />}
      <Toasts list={toasts} onDismiss={dismiss} />
    </div>
  );
}
