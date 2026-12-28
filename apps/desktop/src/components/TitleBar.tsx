import type { MouseEvent, ReactNode } from 'react';
import { Icon } from '../lib/icons';
import { Logo } from './Logo';
import { cx } from '../lib/util';
import type { RunIn } from '../store/ui';

interface TitleBarProps {
  /** the MCP server's chip, shown while the server is on (spec 13.11) */
  mcp?: ReactNode;
  projectName: string; undoLabel: string | null; canRedo: boolean;
  /** the project's name (null: work without a project); its button opens the project's menu (onMenu 'project') */
  home: string | null;
  /** the work without a project has changes that are in no project */
  changed?: boolean;
  busy: boolean;
  /** what builds the project (KickAss.jar or 64tass, Settings.assembler); missing: KickAss.jar */
  asmTool?: string;
  /** the project was opened from a VICE snapshot: Build & Run restarts it as it was */
  snapshot?: boolean;
  /** the project was opened from a cartridge: Build & Run attaches the rebuilt image */
  cartridge?: boolean;
  /** where Build & Run starts the program: Mimir's own C64 or VICE (its arrow's menu picks it) */
  runIn: RunIn;
  /** the menus of the row (spec 14.1, Menyraden): File, View, Tools and Help, each as the mode has it (an Assembler
   *  project's or another's). A menu's button opens it and closes it while it is open; while one of the row's menus is
   *  open (the project's too), the pointer on another's button opens that one in its place */
  onMenu: (menu: TitleMenu, e: MouseEvent<HTMLElement>, hover?: boolean) => void;
  /** the menu of the title bar that is open (null: none) */
  openMenu: string | null;
  onUndo: () => void; onRedo: () => void; onPalette: () => void;
  onBuild: () => void; onTerminal: () => void; onSettings: () => void;
  /** the menu beside Build & Run (spec 14.1, Titelraden): Verify, Export and the rest of what is done with the source;
   *  its button opens it, and closes it while it is open */
  onBuildMenu: (e: MouseEvent<HTMLElement>) => void; buildOpen: boolean;
  /** the external editor the export opens in (null: none is set and none was found) */
  editor: string | null; onEditor: () => void;
  onToggleSide: () => void; onToggleInspector: () => void;
  /** the panel at the right has SidTracker's shortcuts, not the inspector */
  keysPanel?: boolean;
  /** the Analysis overview (14.1b) opened again, as after a load; without files to analyse there is none */
  onOverview: () => void; canOverview: boolean;
  /** the C64 Ultimate window (spec 13.2i), and whether a device is set: none, an address is set, or it has answered */
  onUltimate: () => void; ultimate: 'none' | 'set' | 'on';
  /** the file manager (spec 13.5u) */
  onFiles: () => void;
  /** the user manual, in a tab of its own */
  onManual: () => void;
  /** an Assembler project (spec 10.7): no overview, verify, export, external editor or Run here (the Assembler tab has
   *  its own Run, F5 and Ctrl+Enter); false: another project */
  asm?: boolean;
  /** a SidTracker project (spec 10.11): none of those either, and no undo here (SidTracker has the song's own) */
  tracker?: boolean;
}

/** the menus of the title bar's row, left to right (the project's button first): ← and → in one open the next */
export const TITLE_MENUS = ['project', 'file', 'view', 'tools', 'help'] as const;
export type TitleMenu = typeof TITLE_MENUS[number];
/** what each menu of the row has, in its button's tip, as the mode has it */
const MENU_TIPS: Record<Exclude<TitleMenu, 'project'>, (asm: boolean) => string> = {
  file: asm => asm ? 'File: disks and tapes in the drive and the datasette, the project exported to a disk image or released, build.bat and build.sh, and saving the project (Ctrl+S)'
    : 'File: open PRG files (Ctrl+O), a cartridge, a VICE snapshot or its quicksave, mount disks and insert tapes, go on in the Assembler, and save the project (Ctrl+S)',
  view: asm => `View: the tabs, the side panel's views, ${asm ? 'the Assembler\'s output under the code' : 'the bottom panel\'s tabs'}, which panels show, and the theme`,
  tools: asm => `Tools: Settings and each of its pages, the command palette, the file manager, the C64 Ultimate, the terminal${asm ? ', the templates and the macro and code libraries' : ', the external editor, the Analysis overview and the build templates'}`,
  help: () => 'Help: the user manual and each of its parts, the keyboard shortcuts, the scripting guide, and the PDFs of both',
};
/** and in a SidTracker project */
const TRACKER_TIPS: Record<Exclude<TitleMenu, 'project' | 'help'>, string> = {
  file: 'File: a new song, opening and exporting one, and saving the project (Ctrl+S)', view: 'View: the tabs, and the theme',
  tools: 'Tools: Settings and each of its pages, the command palette, the file manager, the C64 Ultimate and the terminal',
};
const MENU_NAMES: Record<Exclude<TitleMenu, 'project'>, string> = { file: 'File', view: 'View', tools: 'Tools', help: 'Help' };

const TERMINAL = 'Terminal: open a terminal in the project folder, where VICE (x64sc) is on PATH and kickass <file.asm> runs Kick Assembler';

/** Build & Run's tooltip: what builds the project, and what is started where (spec 13.2: Mimir's C64 or VICE) */
const buildTitle = (p: TitleBarProps): string => {
  const tool = p.asmTool ?? 'KickAss.jar';
  if (p.runIn === 'vice') return `${p.snapshot ? `Build with ${tool} and restart the snapshot in VICE as it was taken, with the built program in its RAM` : p.cartridge ? `Build with ${tool}, rebuild the cartridge and start it in VICE` : `Build with ${tool} and run in VICE`} (F5). The arrow's menu runs it in Mimir's C64 instead`;
  const what = p.snapshot ? 'restart the snapshot in Mimir\'s C64 as it was taken, with the built program in its RAM' : p.cartridge ? 'start the cartridge in Mimir\'s C64' : 'run in Mimir\'s C64';
  return `Build with ${tool} and ${what} (F5): Debug in Mimir going on in the C64's time, its screen beside the listing; Pause, Step and Stop in the debugger's bar. The arrow's menu runs it in VICE instead`;
};

/** the C64 Ultimate's button, with its name beside the icon (the icon alone was not found: "hittar bara den på
 *  command paletten"): lit once the device at the address set has answered */
const ultimateButton = (p: TitleBarProps) => (
  <button className={cx('btn ghost ult-btn', p.ultimate === 'on' && 'ult-on')} onClick={p.onUltimate} aria-label="C64 Ultimate"
    title={`C64 Ultimate: a real C64 on the network (${p.ultimate === 'none' ? 'none is set yet: its window asks for the address' : p.ultimate === 'on' ? 'connected' : 'its address is set'}). Run the program on it (Alt+F5), reset it, put disks in its drives, read and write its memory, type on it`}><Icon name="ultimate" /><span className="hide-narrow">Ultimate</span></button>);

/** the file manager's button, with its name beside the icon */
const filesButton = (p: TitleBarProps) => (
  <button className="btn ghost ult-btn" onClick={p.onFiles} aria-label="Files"
    title="Files: the file manager. This computer and the C64 Ultimate (over FTP) side by side; disk images, tapes and archives are gone into as folders; files are copied and moved between them, and a disk's directory is drawn in (directory art)">
    <Icon name="files" size={15} /><span className="hide-narrow">Files</span></button>
);

export function TitleBar(p: TitleBarProps) {
  return (
    <header className="titlebar">
      <button className="icon-btn only-narrow" aria-label="Toggle sidebar" onClick={p.onToggleSide}><Icon name="menu" /></button>
      <div className="brand"><Logo className="brand-logo" size={20} /><span className="brand-name">Mimir</span><span className="brand-sub">Studio</span></div>
      <button className={cx('proj-chip', !p.home && 'unsaved')} data-tb-menu="project" onMouseDown={e => e.stopPropagation()} onClick={e => p.onMenu('project', e)} aria-haspopup="menu" aria-expanded={p.openMenu === 'project'}
        onMouseEnter={e => { if (p.openMenu && p.openMenu !== 'project' && (TITLE_MENUS as readonly string[]).includes(p.openMenu)) p.onMenu('project', e, true); }} aria-label={p.home ? `Project ${p.home}` : p.changed ? 'No project, changes not saved' : 'No project'}
        title={p.home ? `The project ${p.home}: Mimir saves it in its folder as you work`
          : p.changed ? 'Work without a project, with changes that are in no project: Mimir keeps it for the next start, and asks before a file opened takes its place. Save (Ctrl+S) creates a project and moves the work into its folder'
          : 'Work without a project: Mimir keeps it for the next start. Save (Ctrl+S) creates a project and moves the work into its folder'}>
        <Icon name={p.home ? 'folder' : 'doc'} size={14} /><span>{p.home ?? 'No project'}</span>{!p.home && p.changed && <span className="proj-dot" aria-hidden="true" />}<Icon name="down" size={12} />
      </button>
      {/* the menu row: File, View, Tools, Help (spec 14.1, Menyraden) */}
      <nav className="tb-menus hide-narrow" aria-label="Menus">
        {(['file', 'view', 'tools', 'help'] as const).map(m => (
          <button key={m} className={cx('tb-menu', p.openMenu === m && 'open')} data-tb-menu={m} onMouseDown={e => e.stopPropagation()} onClick={e => p.onMenu(m, e)}
            onMouseEnter={e => { if (p.openMenu && p.openMenu !== m && (TITLE_MENUS as readonly string[]).includes(p.openMenu)) p.onMenu(m, e, true); }}
            aria-haspopup="menu" aria-expanded={p.openMenu === m} title={p.tracker && m !== 'help' ? TRACKER_TIPS[m] : MENU_TIPS[m](!!p.asm)}>{MENU_NAMES[m]}</button>))}
      </nav>
      {!p.tracker && <div className="tb-group hide-narrow">
        <button className="icon-btn" onClick={p.onUndo} disabled={!p.undoLabel} title={p.undoLabel ? `Undo: ${p.undoLabel} (Ctrl+Z)` : 'Nothing to undo'} aria-label="Undo"><Icon name="undo" /></button>
        <button className="icon-btn" onClick={p.onRedo} disabled={!p.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo" /></button>
      </div>}
      <button className="cmd-search hide-narrow" onClick={p.onPalette}><Icon name="search" size={14} /><span>{p.projectName}</span><kbd>Ctrl+Shift+P</kbd></button>
      <span className="grow" />
      {p.mcp}
      {p.asm || p.tracker ? <div className="tb-group">
        {filesButton(p)}
        {ultimateButton(p)}
        <button className="icon-btn" onClick={p.onTerminal} aria-label="Terminal" title={TERMINAL}><Icon name="prompt" /></button>
        <button className="icon-btn" onClick={p.onManual} aria-label="User manual" title="User manual: every part of Mimir explained, with pictures, in a tab of its own (its PDF button saves it as one PDF)"><Icon name="help" /></button>
        <button className="icon-btn" onClick={p.onSettings} aria-label="Settings" title="Settings (Ctrl+,): the theme is on its General page"><Icon name="sliders" /></button>
        <button className="icon-btn only-narrow insp-toggle" aria-label={p.keysPanel ? 'Toggle the shortcuts' : 'Toggle inspector'} onClick={p.onToggleInspector}><Icon name="panel" /></button>
      </div> : <div className="tb-group">
        <button className="icon-btn" onClick={p.onOverview} disabled={!p.canOverview} aria-label="Analysis overview"
          title={p.canOverview ? 'Analysis overview: what the analysis found, with links to each part (the window that opens after a load)' : 'Analysis overview: open a file first'}><Icon name="overview" /></button>
        {filesButton(p)}
        {ultimateButton(p)}
        <button className="icon-btn" onClick={p.onTerminal} aria-label="Terminal" title={TERMINAL}><Icon name="prompt" /></button>
        <button className="icon-btn" onClick={p.onEditor} disabled={p.busy} aria-label="Editor" title={`Open the export in ${p.editor ?? 'an external editor (Sublime Text, Visual Studio Code; Settings → Toolchain)'}: its folder, with the first .asm file open. The project is exported first when it has not been`}><Icon name="code" /></button>
        {/* Build & Run, and beside it the menu with Verify and Export (spec 14.1, Titelraden) */}
        <span className="tb-split">
          <button className="btn primary" onClick={p.onBuild} disabled={p.busy} title={buildTitle(p)}><Icon name="play" /><span className="hide-narrow">Build &amp; Run</span></button>
          <button className="btn primary tb-split-more" onMouseDown={e => e.stopPropagation()} onClick={p.onBuildMenu} disabled={p.busy} aria-label="Build, verify and export" aria-haspopup="menu" aria-expanded={p.buildOpen}
            title={`Where Build & Run runs the program (now ${p.runIn === 'vice' ? 'VICE' : 'Mimir\'s C64'}; the other is a click away), verify the round-trip (F7), export the ${p.asmTool === '64tass' ? '64tass' : 'Kick Assembler'} project to a folder (Ctrl+E), open it in an editor or a terminal`}><Icon name="down" size={12} /></button>
        </span>
        <button className="icon-btn" onClick={p.onManual} aria-label="User manual" title="User manual: every part of Mimir explained, with pictures, in a tab of its own (its PDF button saves it as one PDF)"><Icon name="help" /></button>
        <button className="icon-btn" onClick={p.onSettings} aria-label="Settings" title="Settings (Ctrl+,): the theme is on its General page"><Icon name="sliders" /></button>
        <button className="icon-btn only-narrow insp-toggle" aria-label={p.keysPanel ? 'Toggle the shortcuts' : 'Toggle inspector'} onClick={p.onToggleInspector}><Icon name="panel" /></button>
      </div>}
    </header>
  );
}
