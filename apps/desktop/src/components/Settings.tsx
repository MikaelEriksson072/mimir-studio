/* Settings: pages in a list on the left, grouped by where they are kept: the app's own preferences (General, kept by
 * the window), the project's analysis and assembler output (saved in the project) and the toolchain (stored by the main
 * process), split into Assemblers, VICE & music, Debuggers, C64 Ultimate and Packers & editor. In an Assembler project the Project group
 * is its own page instead (Assembler project: the language, the main file, its own arguments for the assembler, where
 * Debug runs, and names or addresses for the registers and KERNAL routines in the code Mimir writes), the analysis and the
 * assembler output being a re-assembled program's. Each setting has a line saying what
 * it does and the rest of its explanation behind More; the search box looks through every page. */
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ultimateTitle, type UltimateFound } from '@mimir/core';
import { ultimateAsk } from '../lib/ultimate';
import { DEFAULT_ASM_FORMAT, type AsmFormatRules, DEFAULT_SETTINGS, PICTURE_FORMATS_HIRES, PICTURE_FORMATS_MC, pictureFormatName, type ScriptLang, type Settings } from '@mimir/core';
import { cx } from '../lib/util';
import type { DiskLook, InspectorMode, Theme } from '../store/ui';
import type { AsmMachineKind } from '../store/assembler';
import type { EditorInfo, LocateKey } from '../../shared/ipc';
import { Modal } from './Modal';
import { McpSetup } from './Mcp';
import { CodeColorsEditor } from './CodeColors';
import { FormatSample } from './FormatSample';
import { CODE_COLOR_LABELS, CODE_PRESETS, DEFAULT_CODE_COLORS, OWN_SLOTS, ownId, type CodeColors } from '../lib/codecolors';

type Key = keyof Settings;

const kr = window.kr;

/** the app's own preferences in Settings → General */
export interface AppPrefs {
  /** the window's colours, dark or light (the title bar's button until spec 14.1, Titelraden) */
  theme: Theme;
  /** the start screen is shown when the app starts */
  startScreen: boolean;
  /** the inspector always open, or folded in until it is needed */
  inspector: InspectorMode;
  /** sprites, charsets and bitmaps drawn as they look in the listing, instead of their .byte rows */
  gfxPictures: boolean;
  /** a packed file is unpacked as it is opened */
  autoUnpack: boolean;
  /** the overview of the analysis opens when a file is opened and analysed */
  overview: boolean;
  /** the mounted disk's directory in the Explorer: Mimir's list or the C64's screen */
  diskLook: DiskLook;
  /** marking a range merges it with the blocks of that type next to it */
  autoMerge: boolean;
  /** a routine that is named is remembered, and its name suggested in other projects */
  learnRoutines: boolean;
  /** the Assembler's editor suggests what most likely comes next at the caret (Tab takes it) */
  asmSuggest: boolean;
  /** format assist: a line of an Assembler source is laid out by the rules as it is left with Return */
  formatAssist: boolean;
  /** the rules format assist lays a source out by */
  asmFormat: AsmFormatRules;
  /** a line beside a source's code from each branch and JMP to where it goes */
  scopeTrace: boolean;
  /** the colours of the code: the scheme used and the own slots (Code colours) */
  codeColors: CodeColors;
}
/** a source typed with everything at the left edge, which Settings → Format assist shows laid out by the rules */
const FORMAT_SAMPLE: Record<ScriptLang, string> = {
  kickass: `.const BORDER=$D020 // the border
*=$0810
start: LDA #$0E // light blue
sta BORDER
ldx #0
!: lda text,x // each letter
beq done
jsr $FFD2
inx
bne !-
done: rts
text: .byte $48,$49,0
.macro Wait(n) {
ldy #n
!: dey
bne !-
.if (n>9) {
nop
}
}`,
  '64tass': `border = $D020 ; the border
* = $0810
start LDA #$0E ; light blue
sta border
ldx #0
- lda text,x ; each letter
beq done
jsr $FFD2
inx
bne -
done rts
text .byte $48,$49,0
wait .macro
ldy #\\1
- dey
bne -
.if \\1>9
nop
.fi
.endm`,
};
const DEFAULT_PREFS: AppPrefs = { theme: 'dark', startScreen: true, inspector: 'open', gfxPictures: true, autoUnpack: false, overview: true, diskLook: 'mimir', autoMerge: true, learnRoutines: true, asmSuggest: true, formatAssist: false, asmFormat: DEFAULT_ASM_FORMAT, scopeTrace: false, codeColors: DEFAULT_CODE_COLORS };
type PrefBool = { [K in keyof AppPrefs]: AppPrefs[K] extends boolean ? K : never }[keyof AppPrefs];

/** an Assembler project's own settings (Settings → Assembler project): the language, the main file and the arguments
 *  are kept in its project file, where Debug runs by the app for its folder */
export interface AsmSettings {
  lang: ScriptLang;
  /** null: the one Mimir finds */
  main: string | null;
  /** more arguments for the assembler, as typed */
  args: string;
  machine: AsmMachineKind;
}
/** what the page shows besides: the sources in the folder, the main file Mimir finds */
export interface AsmSettingsInfo { sources: string[]; found: string | null }

type PageId = 'general' | 'format' | 'colors' | 'analysis' | 'output' | 'asmproject' | 'assemblers' | 'vice' | 'debuggers' | 'ultimate' | 'tools' | 'mcp';
export type SettingsPage = PageId;
type Group = 'App' | 'Project' | 'Toolchain';
const GROUPS: readonly Group[] = ['App', 'Project', 'Toolchain'];
/** the pages by their group, in the order Settings lists them, with the names it gives them: the title bar's Tools menu
 *  opens Settings at one (an Assembler project has no Analysis or Assembler output page, a re-assembled program no
 *  Assembler project page: `shows`) */
export const SETTINGS_PAGES: readonly { id: PageId; label: string; group: Group }[] = [
  { id: 'general', label: 'General', group: 'App' }, { id: 'format', label: 'Format assist', group: 'App' }, { id: 'colors', label: 'Code colours', group: 'App' },
  { id: 'asmproject', label: 'Assembler project', group: 'Project' }, { id: 'analysis', label: 'Analysis', group: 'Project' }, { id: 'output', label: 'Assembler output', group: 'Project' },
  { id: 'assemblers', label: 'Assemblers', group: 'Toolchain' }, { id: 'vice', label: 'VICE & music', group: 'Toolchain' }, { id: 'debuggers', label: 'Debuggers', group: 'Toolchain' },
  { id: 'tools', label: 'Packers & editor', group: 'Toolchain' }, { id: 'ultimate', label: 'C64 Ultimate', group: 'Toolchain' }, { id: 'mcp', label: 'MCP', group: 'Toolchain' },
];
/** the pages a project has: an Assembler project no Analysis or Assembler output, another no Assembler project */
export const settingsPageShown = (p: PageId, asm: boolean): boolean => (asm ? p !== 'analysis' && p !== 'output' : p !== 'asmproject');

/** the page the dialog opens at: the one it was last on, while the app runs */
let lastPage: PageId = 'general';

/** one setting: its label, a line under it, and the rest of what there is to say behind More */
interface Item {
  /** the setting's key; its control is set-<id>, the line under it set-<id>-help */
  id: string;
  label: string;
  help?: string;
  /** behind More; a new line starts a paragraph */
  more?: string;
  /** more text the search looks through (a select's options) */
  words?: string;
  /** a checkbox, its label beside it */
  check?: boolean;
  control: ReactNode;
  /** under the control (what Choose folder… did not find) */
  after?: ReactNode;
}
/** `extra`: under the section's settings (the sample of Format assist) */
interface Section { title?: string; items: Item[]; grid?: boolean; note?: string; extra?: ReactNode }
interface Page { id: PageId; label: string; group: Group; where: string; sections: Section[]; foot?: string }

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `editors`: Sublime Text and Visual Studio Code where they are installed (the desktop app finds them); `asm`: an
 *  Assembler project's settings (its page instead of Analysis and Assembler output), with `asmInfo`; `page`: the page
 *  it opens at (else the one it was last on) */
export function SettingsModal({ settings, prefs: prefs0, desktop, editors, asm: asm0, asmInfo, page: page0, onSave, onClose }: {
  settings: Settings; prefs: AppPrefs; desktop: boolean; editors: EditorInfo[]; asm?: AsmSettings | null; asmInfo?: AsmSettingsInfo; page?: SettingsPage;
  onSave: (s: Settings, prefs: AppPrefs, asm: AsmSettings | null) => void; onClose: () => void;
}) {
  const [s, setS] = useState<Settings>(settings);
  const [prefs, setPrefs] = useState<AppPrefs>(prefs0);
  const [asm, setAsm] = useState<AsmSettings | null>(asm0 ?? null);
  // (an Assembler project has no Analysis or Assembler output page, a re-assembled program no Assembler project page)
  const shows = (p: PageId) => settingsPageShown(p, !!asm0);
  const [page, setPageState] = useState<PageId>(() => [page0, lastPage].find((p): p is PageId => !!p && shows(p)) ?? 'general');
  const setPage = (p: PageId) => { lastPage = p; setPageState(p); };
  const [query, setQuery] = useState('');
  /** the settings whose More is turned the other way from how the search left it */
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const mainRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { searchRef.current?.focus(); }, []);
  useEffect(() => { if (mainRef.current) mainRef.current.scrollTop = 0; }, [page, query]);
  useEffect(() => { setFlipped(new Set()); }, [query]);

  const set = <K extends Key>(k: K, v: Settings[K]) => setS(o => ({ ...o, [k]: v }));
  /** Choose folder…: what was not found in the folder picked (the field then keeps its path) */
  const [missing, setMissing] = useState<Partial<Record<LocateKey, string>>>({});
  const locate = async (k: LocateKey) => {
    try {
      const r = await kr!.locateTool({ key: k, current: String(s[k]) });
      if (!r) return;
      if (r.path) set(k, r.path);
      setMissing(m => ({ ...m, [k]: r.found || r.path ? undefined : `${r.looked.join(' or ')} is not in ${r.dir} or the folders in it: the field keeps what it had.` }));
    } catch (err) {
      setMissing(m => ({ ...m, [k]: err instanceof Error ? err.message : String(err) }));
    }
  };

  /** the C64 Ultimate page: what the address in the form answered to Test, and the devices Find found */
  const [ultTest, setUltTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [ultFound, setUltFound] = useState<UltimateFound[] | null>(null);
  const [ultBusy, setUltBusy] = useState<'test' | 'find' | null>(null);
  const testUltimate = async () => {
    setUltBusy('test'); setUltTest(null);
    const r = await ultimateAsk({ op: 'info', host: s.ultimateHost, password: s.ultimatePassword });
    setUltBusy(null);
    setUltTest(r.ok && r.info ? { ok: true, text: `It answers: ${ultimateTitle(r.info)}${r.info.core ? `, core ${r.info.core}` : ''}${r.drives?.length ? `; ${r.drives.filter(d => d.id !== 'softiec').length} drives` : ''}. Save settings keeps the address.` } : { ok: false, text: r.ok ? 'It did not say what it is' : r.error });
  };
  const findUltimate = async () => {
    setUltBusy('find'); setUltFound(null);
    const r = await ultimateAsk({ op: 'find' });
    setUltBusy(null);
    if (r.ok) setUltFound(r.found ?? []); else setUltTest({ ok: false, text: r.error });
  };

  // ---- the controls, each with its label, line and More ----
  const described = (k: string, help?: string, more?: string) => (help || more ? `set-${k}-help` : undefined);
  const chk = (k: Key, label: string, help?: string, more?: string): Item => ({ id: k, label, help, more, check: true,
    control: <input id={`set-${k}`} type="checkbox" checked={!!s[k]} aria-describedby={described(k, help, more)} onChange={e => set(k, e.target.checked as never)} /> });
  const pchk = (k: PrefBool, label: string, help?: string, more?: string): Item => ({ id: k, label, help, more, check: true,
    control: <input id={`set-${k}`} type="checkbox" checked={prefs[k]} aria-describedby={described(k, help, more)} onChange={e => setPrefs(p => ({ ...p, [k]: e.target.checked }))} /> });
  const sel = (k: Key, label: string, opts: [string | number, string][], help?: string, more?: string): Item => ({ id: k, label, help, more, words: opts.map(o => o[1]).join(' '),
    control: <select id={`set-${k}`} value={String(s[k])} aria-describedby={described(k, help, more)} onChange={e => set(k, (isNaN(+e.target.value) ? e.target.value : +e.target.value) as never)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> });
  const psel = <K extends 'theme' | 'inspector' | 'diskLook'>(k: K, label: string, opts: [AppPrefs[K], string][], help?: string, more?: string): Item => ({ id: k, label, help, more, words: opts.map(o => o[1]).join(' '),
    control: <select id={`set-${k}`} value={prefs[k]} aria-describedby={described(k, help, more)} onChange={e => setPrefs(p => ({ ...p, [k]: e.target.value as AppPrefs[K] }))}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> });
  /** a rule of format assist (prefs.asmFormat): one of a few values */
  const fsel = <K extends Exclude<keyof AsmFormatRules, 'tabs' | 'tabSize' | 'loops'>>(k: K, label: string, opts0: [AsmFormatRules[K], string][], help?: string, more?: string): Item => {
    // (a value set by hand that is none of the choices is one of them here)
    const cur = prefs.asmFormat[k], opts = opts0.some(o => o[0] === cur) ? opts0 : [...opts0, [cur, String(cur)] as [AsmFormatRules[K], string]];
    return { id: `fmt-${k}`, label, help, more, words: opts.map(o => o[1]).join(' '),
      control: <select id={`set-fmt-${k}`} value={String(cur)} aria-describedby={described(`fmt-${k}`, help, more)} onChange={e => { const v = opts.find(o => String(o[0]) === e.target.value)![0]; setPrefs(p => ({ ...p, asmFormat: { ...p.asmFormat, [k]: v } })); }}>
        {opts.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select> };
  };
  const txt = (k: Key, label: string, help?: string, more?: string): Item => ({ id: k, label, help, more,
    control: <input id={`set-${k}`} className="mono" value={String(s[k])} aria-describedby={described(k, help, more)} onChange={e => set(k, e.target.value as never)} spellCheck={false} /> });
  /** a path to a program or file, with Choose folder… in the desktop app (labelled by id: a label around the row would
   *  take its buttons into the field's name) */
  const path = (k: LocateKey, label: string, help?: string, more?: string, o: { placeholder?: string; extra?: ReactNode } = {}): Item => ({ id: k, label, help, more,
    control: <div className="field-row"><input id={`set-${k}`} className="mono" value={String(s[k])} placeholder={o.placeholder} aria-describedby={described(k, help, more)} onChange={e => { set(k, e.target.value); setMissing(m => ({ ...m, [k]: undefined })); }} spellCheck={false} />
      {o.extra}
      {desktop && kr && <button type="button" className="btn small" aria-label={`Choose folder for ${label}`} title={`Choose the folder it is in: Mimir finds ${label} there`} onClick={() => void locate(k)}>Choose folder…</button>}</div>,
    after: missing[k] && <small className="warn-text" role="status">{missing[k]}</small> });

  const tass = s.assembler === '64tass';
  const kept = desktop ? 'Kept by the app, for every project.' : 'Running outside the desktop app.';
  const inProject = 'Saved in the project; a file you open next keeps them.';
  const tools = desktop ? 'Kept by the app, for every project. Mimir starts each program with a list of arguments, never through a shell.' : 'Running outside the desktop app: these paths only fill in the exported build scripts.';
  const chooseFolder = desktop && kr ? 'Choose folder… looks for the program in the folder you pick, in its bin (or win32) folder and in the folders in it, so the folder a zip unpacked to will do. When it is not there, a file dialog opens in that folder.' : undefined;
  const editorFound = desktop ? (editors.length ? `, here ${editors[0].name}` : ', and neither was found') : '';

  /** Project → Assembler project: what an Assembler project is written for and builds, its own arguments for the
   *  assembler, where Debug runs, and how the code Mimir writes in it (Import, the KERNAL tab) names the registers and
   *  KERNAL routines (the project's settings.hwInclude, as a re-assembled program's Assembler output page has it) */
  const asmPage = (a: AsmSettings): Page => {
    const kick = a.lang !== '64tass', tool = kick ? 'Kick Assembler' : '64tass', toolArgs = (kick ? s.kickArgs : s.tassArgs).trim();
    const put = (p: Partial<AsmSettings>) => setAsm(o => o && { ...o, ...p });
    const sources = asmInfo?.sources ?? [];
    return { id: 'asmproject', label: 'Assembler project', group: 'Project', where: 'Saved in the project file; where Debug runs is kept by the app, for this project\'s folder.', sections: [
      { title: 'Building', items: [
        { id: 'asmLang', label: 'Language', help: 'What the sources are written for: Mimir checks them as that while you type, and Run, Build and Release build them with it.',
          more: 'The pill beside the file name in the Assembler switches it too. Kick Assembler is built with KickAss.jar (it needs Java), 64tass with the 64tass that comes with Mimir or the one in Toolchain → Assemblers. The sources stay as they are: written for the other one, they have to be changed by hand.',
          words: 'Kick Assembler 64tass',
          control: <select id="set-asmLang" value={a.lang} aria-describedby="set-asmLang-help" onChange={e => put({ lang: e.target.value === '64tass' ? '64tass' : 'kickass' })}>
            <option value="kickass">Kick Assembler</option><option value="64tass">64tass</option></select> },
        { id: 'asmMain', label: 'Main file', help: `The source Run, Build, Release and Debug build; the others are what it imports.${asmInfo?.found ? ` Mimir finds ${asmInfo.found}.` : ''}`,
          more: 'Found by Mimir: the source that starts a program and that no other source imports. Right-click a source in the Assembler\'s file list to make it the main file there.',
          words: sources.join(' '),
          control: <select id="set-asmMain" className="mono" value={a.main ?? ''} aria-describedby="set-asmMain-help" onChange={e => put({ main: e.target.value || null })}>
            <option value="">{asmInfo?.found ? `${asmInfo.found} (found)` : 'Found by Mimir'}</option>
            {[...new Set([...sources, ...(a.main ? [a.main] : [])])].map(p => <option key={p} value={p}>{p}{sources.includes(p) ? '' : ' (not in the folder)'}</option>)}</select> },
        { id: 'asmArgs', label: 'More arguments', help: `For ${tool} in this project, after the toolchain's. ${kick ? '`-define DEBUG` defines DEBUG for `#if DEBUG`' : '`-D DEBUG=1` defines DEBUG as 1 for `.if DEBUG`'}; Mimir's own check knows it too.`,
          more: `They come after the ones in Toolchain → Assemblers (${toolArgs ? `\`${toolArgs}\`` : 'none now'}), in Run, Build, Release, Shift+F5 and the build.bat and build.sh Mimir writes. `
            + `Mimir's own check, which runs as you type, takes the defines in both: ${kick ? '`-define NAME` (more than one: `-define DEBUG -define MUSIC`)' : '`-D NAME=value` or `-DNAME=value` (`-D NAME` alone is 0, as 64tass gives it); a source that defines the name again is an error, as in 64tass, unless it does so in `.weak` … `.endweak`, which gives way'}; the other arguments are the build's only. `
            + 'Quotes keep spaces in one argument; Mimir passes them to the assembler without a shell.',
          words: 'define arguments command line',
          control: <input id="set-asmArgs" className="mono" value={a.args} placeholder={kick ? '-define DEBUG' : '-D DEBUG=1'} aria-describedby="set-asmArgs-help" onChange={e => put({ args: e.target.value })} spellCheck={false} /> },
      ] },
      { title: 'Debugging', items: [
        { id: 'asmMachine', label: 'Debug runs in', help: 'Whole C64 (the default): Sindri\'s C64 with VICE\'s ROMs. Memory only: Mimir\'s 6510 with the program\'s memory.',
          more: 'The whole C64 has BASIC, the KERNAL, the VIC, the CIAs and their interrupts, the keyboard and the screen as the VIC draws it, live. Memory only needs no VICE, runs a routine to its end at once with Continue and has no interrupts while you step; the KERNAL\'s printing routines are done on the C64 screen beside the code, and there are no ROMs or I/O. Without VICE\'s ROMs Debug runs in memory only. The Runs in box beside Debug in the Assembler switches it too.',
          words: 'memory only whole c64 sindri',
          control: <select id="set-asmMachine" value={a.machine} aria-describedby="set-asmMachine-help" onChange={e => put({ machine: e.target.value === 'memory' ? 'memory' : 'c64' })}>
            <option value="c64">Whole C64</option><option value="memory">Memory only</option></select> },
      ] },
      { title: 'Code Mimir writes', items: [
        sel('hwInclude', 'Hardware registers and KERNAL routines', [['import', `Names from include/c64-hardware.asm (${kick ? '#import' : '.include'})`], ['inline', `Names defined in the sources (${kick ? '.label' : 'name = $d020'} lines)`], ['none', 'Real addresses ($d020, $ffd2)']],
          'In the code Mimir writes for you: a program Import disassembles, the templates, and the calls the KERNAL tab puts in. What you write yourself stays as you write it.',
          'Names: a program Import disassembles writes `sta VIC_BORDER_COLOR` and `jsr CHROUT`, the names from include/c64-hardware.asm in its folder (its sources import it) or from lines in each source that define the names it uses. Real addresses: `sta $d020` and `jsr $ffd2`, with no include/c64-hardware.asm. The comments name the register or routine either way.\n'
          + 'A template (Macros and code → Templates) writes `sta VIC_RASTER` and `jmp IRQ_HANDLER` by name, or `sta $d012` and `jmp $ea31`. Its names come from include/c64-hardware.asm beside the main file (written when it is not there, and imported by the main file) or are defined at the top of the template\'s file. A name the program defines already is not defined again, as the assemblers refuse a name twice: a program that defines a name of the include itself (CHROUT in kernal.asm, say) gets the others in the template\'s file. The zero page stays as addresses, as the stable IRQ counts its cycles.\n'
          + 'The KERNAL tab starts with jsr CHROUT (by name, from kernal.asm beside the main file) or jsr $ffd2 (by address, its name in a comment) as this says, when the project opens and when this is changed; its two buttons switch it until then. Pointing at an address or a name in the editor shows the register or routine either way.'),
      ] },
    ] };
  };

  const allPages: Page[] = [
    { id: 'general', label: 'General', group: 'App', where: desktop ? kept : 'Running outside the desktop app: there is no start screen.', sections: [
      { title: 'Starting and opening files', items: [
        pchk('startScreen', 'Show the start screen when Mimir starts', 'Continue, a new project, open one, or work without a project.',
          'Off: Mimir goes on with what you worked on last (the start screen still comes when that project is gone). The project button in the title bar shows it at any time.'),
        ...(desktop ? [chk('rememberWindow', 'Open the window where it was on these screens', 'Its place and size are kept for each set of screens, a laptop\'s alone or with a large screen beside it: Mimir opens as it was closed on the screens it starts on.',
          'A set of screens is the screens connected, their sizes and where they stand in Windows\' display settings: the laptop\'s screen alone is one, the laptop with a large screen beside it another, the large screen alone a third. For each, Mimir keeps where the window was and how large when you closed it, and whether it was maximized or in full screen; the next time it starts on those screens, the window opens so.\n'
          + 'When the screens change while Mimir runs (the laptop put in its dock, a screen unplugged), the window goes to where it was on the new set, when it has been on it. On screens it has not been on, it opens in the middle of the main screen, 1480 × 920 or as much of that as the screen has. A place that is no longer on a screen (the taskbar moved, a screen set to another size) is moved onto it.\n'
          + 'Off: the window always opens in the middle of the main screen, and its place is not kept. Switched on again, the place it has when Mimir closes is kept, and what was kept before for other screens is used again.')] : []),
        ...(desktop ? [sel('filePicker', 'File picker', [['mimir', 'Mimir\'s own: one side of Files, filtered'], ['windows', 'Windows\' own dialog']],
          'Where a file is opened or mounted (programs, cartridges, snapshots, disks, tapes, a project, sources), where a folder is asked for, and where a file is saved.',
          'Mimir\'s own picker is one side of the Files window: the folder\'s files listed with only those of the kind asked for shown (a list under it shows the others, All files every file), the favourites of Files in its Go to… list, and a file commander\'s keys: Enter goes into a folder or picks a file, Backspace goes up, Space or Insert marks where several may be picked, a letter goes to the next name that starts with it, Ctrl+L to the name field, where a name or a whole path can be typed, F7 makes a folder, Esc cancels. Its Windows\' dialog… button picks in Windows\' own dialog that once.\n'
          + 'To save (a project, a packed file, a picture, a quicksave, a PDF, exported macros), the name field has the name suggested: a name typed there is saved in the folder the picker is in, with the extension of the kind of file added when it has none; a whole path is saved where it says; a folder typed is gone into. A file picked in the list is written over only once you say Replace.\n'
          + 'Each kind of file has its own folder, with either picker: the dialog for tapes opens where a tape was picked last, the one for disks where a disk was, and programs, cartridges, VICE snapshots, projects and sources each have theirs. A disk or a tape picked in another dialog (Smart attach, Ctrl+O) is kept as the folder of disks or tapes too. A kind that has none yet opens where any file was picked last.\n'
          + 'Windows\' own dialog: Windows\' Open and Save dialogs, as Mimir had before, with the same filters and the same folders kept for each kind.')] : []),
        pchk('overview', 'Show an overview of the analysis when a file is opened', 'Once the analysis is done, a window says what it found, with links to each part.',
          'It shows the program start, packing, loaders, problems, the blocks by type, code, graphics and music, with links to each part and to the listing, the .asm source, Graphics and Memory. A link, a click outside it or Esc closes it. The Analysis overview button in the title bar (and the command palette) shows it again at any time, also when this is off.'),
        pchk('autoUnpack', 'Unpack packed files when they are opened', 'As Unpack does, without the click.',
          'When Sindri (or the external unpacker in Toolchain → Packers & editor) finds a file you open packed, it is unpacked at once. In a project, Ctrl+Z brings the packed file back. A file Sindri cannot unpack stays as it was opened.'),
      ] },
      { title: 'Listing', items: [
        pchk('gfxPictures', 'Show graphics as pictures in the listing and the Assembler', 'Sprites, charsets and bitmaps are drawn as they look instead of as .byte rows, and a colour table as its colours.',
          'They are drawn in the colours of the Graphics tab, multicolour as the VIC registers say or as set for the block. Click a character, a sprite or a bitmap cell to select its bytes. A colour table (Mark as → Colour table, or one the analysis found) is drawn as its colours in a box under its header, a row each .byte line, with its .byte lines under it; a click on a colour picks its byte, and the Inspector plays its rows. The source and the export still write .byte.\n'
          + 'In an Assembler project the same goes for the editor: the .byte lines of a block marked as sprites, a charset or a bitmap (Insert block, // @block sprite … // @end) are drawn above them, and they are hidden while the caret is not on one of them. A double-click on the picture puts the caret on the line of what is under the pointer: the lines are shown under the picture to be edited, and it is drawn again as you type. A line that imports a file (.import binary, .binary) stays, with the picture of its bytes under it. The pencil beside a picture draws in it, as Draw in the Graphics tab: the lines that write the bytes change.'),
        pchk('autoMerge', 'Auto merge when marking blocks', 'A range marked as a type joins the blocks of that type right before and after it.',
          'Marking a selection or a block as a type (C Code, D Bytes, W Words, T Text and the others in Mark as) merges it with the block right before and the block right after it when they are of that type (text in the same encoding) and in the same file: one block. Code merged so is one block, not a block per routine. Off: the marked range is a block of its own. Ctrl+Z takes a merge back.'),
      ] },
      { title: 'Names', items: [
        pchk('learnRoutines', 'Learn the routines I name', 'A routine you name is remembered by its code, and other projects with the same routine get the name suggested.',
          'When you name a routine (a JSR target, an interrupt handler, an entry point), Mimir keeps a fingerprint of it: its bytes, with the addresses inside the program left out, so the routine is known again wherever it is linked. A project that has it gets the name suggested: in the analysis overview (Known routines, Name them all), in the listing\'s right-click menu on the routine, and in the command palette (Name the routines known from other projects). Nothing is named until you say so, and Ctrl+Z takes it back. '
          + 'A routine of a few instructions is not learned: with its addresses left out it would be every loop of its kind. The right-click menu forgets a name that was suggested wrongly; the command palette learns all the routines already named in the open project.\n'
          + 'Off: nothing new is learned. What is known is still suggested.'),
      ] },
      { title: 'Assembler', items: [
        pchk('asmSuggest', 'Suggest what comes next as I type', 'In the Assembler\'s editor: a branch\'s target, the $ of a number and the next address, in grey after the caret. Tab takes it.',
          'A small analysis of the lines above the caret, in an Assembler project\'s sources. After a branch (bne, beq, bpl …) the label of the loop the code above is in, written as the source refers to it: loop, Kick Assembler\'s !- for a !: label, 64tass\'s -. It is suggested where the code looks like a loop: a count stepped right before the branch (dex, inc count), memory compared (cmp $d012, bit $d011), or the label a few instructions up; not a loop that something branches back to already, and not a label a branch above skips to. After jmp, a main loop\'s label. '
          + 'After # the $ of a hex number, or the other half of an address: after lda #<irq and sta $0314, lda # is #>irq and the sta after it $0315. A row of stores goes on (sta $0400,x and sta $0500,x: $0600,x), and in a .byte or .word row a value gets the $ or % of the one before.\n'
          + 'The suggestion is grey text after the caret, only at the end of a line\'s code. Tab takes it, Esc removes it, and anything else you type is typed as always: what does not fit the suggestion makes it go away. Off: nothing is suggested this way. The list of names and instructions that opens as you type stays either way.'),
      ] },
      { title: 'Library', items: [
        { id: 'libraryDir', label: 'Library folder', help: 'Where the SID tunes, sprites, charsets, bitmaps and debugger snapshots you add to the library are kept. Empty: Mimir\\Library in your documents folder.',
          more: 'The library has a folder for each kind (SIDs, Sprites, Chars, Bitmaps, Snapshots), each a file other tools read too (.sid, .spr, .64c, a paint program\'s picture; a snapshot in VICE\'s .vsf format, with the modules Mimir reads) named after where it was found, and library.json, which keeps where each was taken from and how it is drawn. Files you put in those folders yourself are in the library too. A folder picked here is used from the next time the library is read; the files in the old one stay there.',
          words: 'sid sprites chars charset bitmaps snapshots library folder',
          control: <div className="field-row"><input id="set-libraryDir" className="mono" value={s.libraryDir} placeholder="Mimir\Library in the documents folder" aria-describedby="set-libraryDir-help" onChange={e => set('libraryDir', e.target.value)} spellCheck={false} />
            {desktop && kr && <button type="button" className="btn small" aria-label="Choose the library folder" onClick={() => { kr.libraryPick({ current: s.libraryDir }).then(r => { if (r) set('libraryDir', r.dir); }).catch(() => undefined); }}>Choose…</button>}</div> },
        sel('bitmapFormatMc', 'Multicolour bitmaps are saved as', PICTURE_FORMATS_MC.map(f => [f, pictureFormatName(f)]), 'The picture format a multicolour bitmap added to the library gets, in its Bitmaps folder.',
          'Koala Painter: load address $6000, the bitmap, the screen matrix ($7f40), colour RAM ($8328) and the background ($8710), 10003 bytes. Advanced Art Studio: load address $2000, the bitmap, the screen matrix ($3f40), the border and background ($4328), colour RAM ($4338), 10018 bytes. '
          + 'Add to library can pick the other one for a picture; the Bitmaps folder reads both (.kla, .koa, .ocp, .mpic), also files you put there yourself.'),
        sel('bitmapFormatHires', 'Hires bitmaps are saved as', PICTURE_FORMATS_HIRES.map(f => [f, pictureFormatName(f)]), 'The picture format a hires bitmap added to the library gets.',
          'Art Studio: load address $2000, the bitmap, the screen matrix ($3f40) and the border, 9009 bytes. Doodle!: load address $5c00, the screen matrix, then the bitmap at $6000, 9218 bytes. The Bitmaps folder reads both (.art, .dd, .ddl).'),
      ] },
      { title: 'Panels', items: [
        psel('theme', 'Theme', [['dark', 'Dark'], ['light', 'Light']], 'The colours of the whole window: dark, or light.',
          'The listing, the Assembler\'s editor and the scripts\' editor follow it, unless Code colours has a scheme with a background of its own. It was a button in the title bar; the command palette has Toggle light / dark theme too.'),
        psel('inspector', 'Inspector (the panel on the right)', [['open', 'Always open'], ['auto', 'Folded in: opens when you need it, folds in when you click outside it']],
          'Folded in, it is a strip at the right edge and the listing gets its room.',
          'A click on the strip, or on the start of a block (its header in the listing), opens the inspector over the editor; a click outside it or Esc folds it in again. The button at the top of the inspector switches between the two.'),
        psel('diskLook', 'The disk and the tape in the Explorer', [['mimir', "Mimir's list: blocks or time, name and type in Mimir's font"], ['c64', 'As on a C64: LOAD"$",8 and LIST, for the tape too, in the C64\'s font and colours']],
          'As on a C64: the screen a C64 shows after LOAD"$",8 and LIST; a tape\'s files as the directory they would make on a disk.',
          'The directory is light blue on blue, the names in PETSCII with their graphics, and whatever their control codes do (colours, RETURN, DEL), as the 1541 and BASIC list them.\n'
          + 'A tape has no directory: its files are listed as they would be on a disk, as VICE lists a tape, the tape\'s name and length on the top line, each file with the blocks it would take on a 1541, every format\'s files, those of a turbo loader with a T before the type (TPRG): the KERNAL cannot load them. FOUND beside Aa shows instead what LOAD prints as it searches the tape to its end, PRESS PLAY ON TAPE, OK, SEARCHING and a FOUND line for each header the KERNAL reads (a data block that starts as a header does gets one too), the turbo loader\'s files listed under it.\n'
          + 'The letters come from VICE\'s character ROM (Toolchain → VICE & music); without it, from Mimir\'s own C64 letters, with no graphics. A click on a file opens it as in Mimir\'s list; Aa beside the eject button switches the character set, as Commodore+Shift does. The screen is as wide as the side panel: drag its edge to see it larger.'),
      ] },
    ] },
    { id: 'format', label: 'Format assist', group: 'App', where: desktop ? 'Kept by the app, for every Assembler project and every 6510 script of the Scripts tab.' : 'Running outside the desktop app.', sections: [
      { items: [
        pchk('formatAssist', 'Lay out each line as I leave it', 'In the Assembler\'s editor and a 6510 script\'s: type the code straight on, and the line you leave falls into place by the rules below. Lines you paste in do too.',
          'With format assist on, Return lays out the line the caret leaves: its label goes to the label column, its code to the code column, the operand and the comment to theirs. The new line starts where code goes; a label typed there moves out to the left by itself when you press Return again. Only the line you leave changes, as a step of its own: Ctrl+Z takes the layout back and leaves the new line.\n'
          + 'A line you typed in is laid out the same way however you leave it for another line: the arrow keys, Page Up and Page Down, Ctrl+Home and Ctrl+End, a click in another line, Go to line, a problem or a label you go to. The caret goes where you put it. A line you only pass is left as it is. While you select text the layout waits, until the caret stands alone in another line.\n'
          + 'Several lines pasted in are laid out as they come, each line the paste put text in, as a step of its own: Ctrl+Z takes the layout back and leaves the lines as they were pasted. Text pasted into one line is text typed in it: laid out as you leave the line. A paste at several carets is left as it is.\n'
          + 'A 6510 script of the Scripts tab has it too, by the same rules and with the same switch (the Format assist button beside its C64 screen button, Shift+Alt+F for the lines selected or the whole script). A script in JavaScript or Python is never laid out.\n'
          + 'Strings and comments are never changed, nor the lines of a block comment or a line Mimir does not know how to read (a statement that goes on from the line above).\n'
          + 'The Format button in the Assembler\'s toolbar turns it on and off too. Its arrow, Shift+Alt+F and the editor\'s right-click menu lay out the lines selected, or the whole file, by the same rules, whether format assist is on or not.'),
        pchk('scopeTrace', 'Show where jumps go (scope trace)', 'A line beside the code from each branch and `jmp` to its label, with an arrow there: orange back to a label above (a loop), blue ahead to one below.',
          'The lines are in the margin, between the line numbers and the code, the shortest nearest to it, so a loop in a loop is drawn within its line. Jumps the same way to the same label share a line. Nothing is written in the source.\n'
          + 'With the cursor on a branch, or on a label, its lines are drawn stronger and the names at both ends are marked in the code; in a loop, the line of the loop round the cursor. An end that is out of sight has its line number at the edge of the view.\n'
          + 'Point at a line to see what goes where, and click it to go there: to the label, or from the label to the jump.\n'
          + 'A jump of more than 100 lines has a short dotted mark at both ends, and its whole line with the cursor on it. A jump to itself is a small loop, and one into another file ends in a dot. Where the source does not say it (`bne *-3`, an address, a label of another file) the last program that assembled does; what neither says has no line.\n'
          + 'Labels are found as the assembler finds them: Kick Assembler\'s `!loop-` and names in scopes, 64tass\'s `-`, `+` and `_local` names. The switch is also in the menu on the arrow of the Assembler\'s Format button, and a 6510 script in the Scripts tab has the lines too.'),
        { id: 'fmt-loops', label: 'The code in a loop a step further in', check: true, words: 'loops scope indent tab branch',
          help: 'What is between a label and the branch back to it stands one step in, a loop in a loop two; the label and the branch stay.',
          more: 'The step is that of Inside a block below, or 4 columns when blocks are not indented. It is written in the source as spaces, or as tabs where the rules have them or the line has them already.\n'
            + 'The code goes in as the loop comes to be, when you leave the line with the branch, and out again when the branch or the label is taken away. This works on its own too, with Lay out each line as I leave it off.\n'
            + 'When you switch it, the source shown in the Assembler follows at once, as one step to undo. Other files are left as they are until you change something in a loop of theirs, or lay them out with Shift+Alt+F.\n'
            + 'A loop is the code from a label to the last branch or `jmp` back to it, when the code between holds together: a branch back to a routine far above, past an `rts`, makes no loop. A line you have put at a column of its own is left where it is.',
          control: <input id="set-fmt-loops" type="checkbox" checked={prefs.asmFormat.loops} aria-describedby="set-fmt-loops-help" onChange={e => setPrefs(p => ({ ...p, asmFormat: { ...p.asmFormat, loops: e.target.checked } }))} /> },
      ] },
      { title: 'Columns', grid: true, items: [
        fsel('code', 'Code column', [2, 3, 4, 6, 8, 10, 12, 16].map(n => [n, String(n)]), 'Where instructions start, counted from the label column.'),
        fsel('operand', 'Operand', [[0, 'One space after'], [5, 'Column 5'], [6, 'Column 6'], [8, 'Column 8']], 'Where it starts, counted from the instruction\'s start.'),
        fsel('comment', 'Comment column', [[0, 'As typed'], ...[16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64].map(n => [n, String(n)] as [number, string])], 'A comment after code; one space after code that reaches it.'),
        fsel('nest', 'Inside a block', [[0, 'Not indented'], [2, '2 more'], [4, '4 more'], [8, '8 more']], 'Inside `{ }` (64tass: `.proc`, `.if`, `.macro` …).',
          'What is inside a block is moved in by this, its labels too. In Kick Assembler a block opened by a line at the label column (`.macro Name() {`, `irq: {`) has its code at the code column as it is, and only a block opened in the code (`.if`, `.for`, a block in a block) is moved in more.'),
        { id: 'fmt-tabs', label: 'Reached with', help: 'Tabs: tab characters up to the column, as wide as the editor shows them.', words: 'spaces tabs',
          control: <select id="set-fmt-tabs" value={prefs.asmFormat.tabs ? 'tabs' : 'spaces'} aria-describedby="set-fmt-tabs-help" onChange={e => setPrefs(p => ({ ...p, asmFormat: { ...p.asmFormat, tabs: e.target.value === 'tabs' } }))}>
            <option value="spaces">Spaces</option><option value="tabs">Tabs</option></select> },
      ] },
      { title: 'Labels, directives and comments', items: [
        fsel('label', 'A label with code after it', [['keep', 'Stays on the code\'s line'], ['fit', 'On the code\'s line when it ends before the code column'], ['own', 'Always a line of its own']],
          'What `loop: lda #0`, typed on one line, becomes.', 'A label that names what follows it keeps its line whatever this says: a scope\'s `irq: {`, and in 64tass `wait .macro`, `irq .proc` and a name given a value.'),
        fsel('directives', 'Directives', [['split', 'Definitions at the label column, the rest with the code'], ['code', 'All with the code'], ['keep', 'As typed']],
          'Where `.const`, `.byte` and the others go.',
          'Definitions: Kick Assembler\'s `.const`, `.var`, `.label`, `.macro`, `.function`, `.namespace`, `.segment`, `.print`, `* =`, `BasicUpstart2` and the `#import` lines, outside every block; inside one they are with the code. Data (`.byte`, `.word`, `.text`, `.fill`) and `.if`, `.for` are with the code. In 64tass every directive is with the code, and a name given a value (`border = $d020`) is at the label column.\n'
          + 'As typed: a directive stays where you put it, and only the values of its row follow the rules.'),
        fsel('commentLine', 'A comment alone on its line', [['keep', 'As typed'], ['code', 'At the code column'], ['label', 'At the label column']], 'A comment with no code before it.'),
      ] },
      { title: 'Writing', grid: true, items: [
        fsel('mnemonics', 'Instructions', [['lower', 'Lower case'], ['keep', 'As typed']], '`LDA` becomes `lda`: both assemblers refuse it in capitals.'),
        fsel('hex', 'Hex digits', [['keep', 'As typed'], ['lower', '$d020'], ['upper', '$D020']]),
        fsel('lists', 'Values of a row', [['keep', 'As typed'], ['tight', '$01,$02'], ['space', '$01, $02']], 'The commas of `.byte`, `.word` and `.fill`.'),
      ] },
      { title: 'A sample by these rules', items: [], extra: <>
        <p className="set-note">{asm?.lang === '64tass' ? '64tass' : 'Kick Assembler'} code typed with everything at the left edge, as the rules lay it out:</p>
        <FormatSample source={FORMAT_SAMPLE[asm?.lang === '64tass' ? '64tass' : 'kickass']} rules={prefs.asmFormat} lang={asm?.lang === '64tass' ? '64tass' : 'kickass'} trace={prefs.scopeTrace} /></> },
    ] },
    // the colours of the code (lib/codecolors.ts, CodeColors.tsx)
    { id: 'colors', label: 'Code colours', group: 'App', where: desktop ? 'Kept by the app, for every project.' : 'Running outside the desktop app.', sections: [
      { items: [
        { id: 'codeScheme', label: 'Colours of the code', help: 'For the re-assembler\'s listing, the .asm source, the Assembler\'s editor and the other code editors: a ready scheme, or one of your own.',
          more: 'Mimir (as it comes) has the theme\'s colours, dark or light as the theme in General is. The others have their own background, whatever the theme. The window round the code (the panels, the headers of the blocks, the menus) keeps the theme\'s colours.\n'
            + `There are ${OWN_SLOTS} slots of your own. Copy a scheme to one with the buttons under the colours, then change any colour: with the picker or as #rrggbb. Its background can be the theme\'s, so it suits both dark and light. The name of a slot is yours to give.\n`
            + 'Opcodes are the instructions (lda, sta), undocumented ones have a colour of their own; comments are yours and Mimir\'s; other text is the operands, the punctuation and what has no colour of its own; addresses and bytes are the listing\'s left columns and the editors\' line numbers.\n'
            + 'The editors are Monaco\'s, which has one set of colours for all of them: the scripts\' editors of the Scripts tab take the scheme too.',
          words: [...CODE_PRESETS.map(p => p.name), ...prefs.codeColors.own.map(o => o.name), ...Object.values(CODE_COLOR_LABELS).map(l => l[0]), 'colour color syntax highlighting theme scheme'].join(' '),
          control: <select id="set-codeScheme" value={prefs.codeColors.scheme} aria-describedby="set-codeScheme-help" onChange={e => { const v = e.target.value; setPrefs(p => ({ ...p, codeColors: { ...p.codeColors, scheme: v } })); }}>
            <optgroup label="Ready">{CODE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            <optgroup label="Your own">{prefs.codeColors.own.map((o, i) => <option key={i} value={ownId(i)}>{o.name}</option>)}</optgroup></select> },
      ], extra: <CodeColorsEditor value={prefs.codeColors} dark={prefs.theme !== 'light'} onChange={cc => setPrefs(p => ({ ...p, codeColors: cc }))} /> },
    ] },
    { id: 'analysis', label: 'Analysis', group: 'Project', where: inProject, sections: [
      { title: 'What to look for', items: [
        chk('detectMusic', 'Detect SID music', 'JMP init/play tables, the code they reach (traced or not), SID register writes and note tables.'),
        chk('detectGfx', 'Detect graphics', 'From $d018/$dd00/sprite pointer writes, then sizes and alignment.'),
        chk('detectText', 'Detect text', 'PETSCII printed through KERNAL, screen codes copied to screen RAM.'),
        chk('nameRoutines', 'Name routines by what they do', 'clear_screen, copy_mem, wait_raster … in place of sub_1234, where the code says it plainly.',
          'A routine nobody named gets a name from its code when it does that one thing: clear_screen or fill_screen, fill_colour_ram, fill_mem, clear_sid, clear_bitmap, copy_mem, copy_charset, print_text, scroll_left (right, up, down), wait_raster, raster_delay, wait_key, wait_fire, wait_space, setup_irq, setup_nmi, restore_irq, restore_nmi, read_joystick, random, init_random, multiply, divide, init_music and play_music; music written as bytes (not loaded from a .sid) gets music_init and music_play. The Inspector\'s Why says what in the code gave the name.\n'
          + 'Your names win: a routine whose name you give another one has its address name again, and the routines known from other projects are suggested over these.'),
      ] },
      { title: 'Tracing the code', items: [
        chk('illegal', 'Trace undocumented opcodes', 'LAX, SAX, DCP, ISC… common in demos.'),
        chk('codeIslands', 'Decode unreached code that reads as a routine', 'Data nothing traced reaches becomes code when it reads as a routine.',
          'That is 6 or more documented instructions ending in RTS or JMP, with no BRK and its branches inside it. Mark it as data (D) where it is not code.'),
        chk('bankTracking', 'Follow the memory configuration ($01) and VIC bank', 'I/O, KERNAL and BASIC accesses are named only where they are banked in.',
          '$dd00 and the $dd02 trick select the VIC bank. Off: accesses to I/O addresses inside the loaded bytes are written as labels, and Problems says why.'),
        chk('deepAnalysis', 'Deep analysis (slower)', 'Traces guesses on trial and keeps those that run into no problem. A large program takes a second or two.',
          'On for new projects: the normal analysis shows at once and the deep one takes its place when it is done.\n'
          + 'It traces guesses (pointer-table targets, interrupt handlers, the load address, code islands further into a data block that call known code, the target a JMP the code changes has as loaded) on trial and keeps them when they run into no problem (an interrupt handler or the load address without the side of a branch that does); does not follow a JSR or JMP into ROM or past a routine that never returns; decides branches by the flags set before them; and analyses again until it decides the same.'),
      ] },
      { title: 'VICE snapshots', items: [
        chk('snapshotZeroPage', 'Include the zero page and the stack', 'Opens the RAM from $0002 instead of $0200, for code that runs there. Applies to the next snapshot you open.',
          'A PC or IRQ handler there is traced. Zero-page variables are then labels of the loaded bytes.'),
      ] },
    ] },
    { id: 'output', label: 'Assembler output', group: 'Project', where: inProject, sections: [
      { title: 'Assembler', items: [
        sel('assembler', 'Assembler', [['kick', 'Kick Assembler 5.x (KickAss.jar)'], ['64tass', '64tass 1.57 (Turbo Assembler syntax)']],
          'The source the listing shows, the export writes, and Verify and Build & Run assemble.',
          '64tass: comments with ;, * = for an address, .logical for a relocated block, .if for a block left out of the build, the music read from its .sid with binary(), texts with .enc "none" or "screen" (letters as 64tass\'s -a tables have them: lower case for the upper case on the C64\'s screen), the undocumented opcodes by 64tass\'s names with .cpu "6502i"; it is built with -a -C.\n'
          + 'Patches and scripts keep the assembler they were written for; new ones are written for this one.'),
        sel('hwInclude', 'Hardware registers and KERNAL routines', [['import', `Names from include/c64-hardware.asm (${tass ? '.include' : '#import'})`], ['inline', `Names defined in the .asm file (${tass ? 'name = $d020' : '.label'} lines)`], ['none', 'Real addresses ($d020, $ffd2), without include/c64-hardware.asm']],
          'With real addresses the listing and the export write `sta $d020` instead of `sta VIC_BORDER_COLOR`, and the comment still names the register (hover shows its name).'),
      ] },
      { title: 'Layout', grid: true, items: [
        sel('hexCase', 'Hex digits', [['lower', '$d020'], ['upper', '$D020']]),
        sel('bytesPerRow', 'Bytes per .byte row', [[8, '8'], [16, '16'], [4, '4']]),
        sel('indent', 'Indent', [[8, '8 spaces'], [4, '4 spaces'], [2, '2 spaces']]),
        sel('commentCol', 'Comment column', [[40, '40'], [48, '48'], [32, '32']]),
      ], note: tass ? 'Mnemonics are always written in lower case (64tass runs with -C, case-sensitive), the undocumented ones by 64tass\'s names (isb, asr, sbx, ane, sha, shs, lds) with .cpu "6502i" at the top.' : 'Mnemonics are always written in lower case: Kick Assembler 5.x rejects upper-case mnemonics.' },
      { title: 'Comments', items: [
        chk('hwComments', 'Comment hardware register accesses', 'What the register or KERNAL routine does, with names or with real addresses.'),
        chk('addrComments', 'Add the original address to every line'),
        sel('notesFormat', 'Bookmarks and comments in the export', [['html', 'NOTES.html: a formatted page with the code in colour (open it in a browser)'], ['txt', 'NOTES.txt: plain text'], ['none', 'No document']],
          'Written only when the project has bookmarks or comments.', 'Both formats list them by address, each with its place in the .asm file and the code around it.'),
      ] },
      { title: 'Export', items: [
        tass ? chk('basicUpstart', 'Write the BASIC stub as one BASIC line', 'As `.word (+), 10` and `.null $9e, format("%d", start)`, when the stub is that line.')
          : chk('basicUpstart', 'Use BasicUpstart2() when the BASIC stub matches it'),
        tass ? chk('musicAsSid', 'Export detected music as a .sid file read with binary()', 'music.init, music.play and music.data, as with Kick Assembler.')
          : chk('musicAsSid', 'Export detected music as a .sid file loaded with LoadSid()'),
        chk('gfxBinary', 'Export charsets and bitmaps as binary files', tass ? 'Read with `.binary`.' : 'Read with `.import binary`.'),
      ] },
    ] },
    ...(asm ? [asmPage(asm)] : []),
    { id: 'assemblers', label: 'Assemblers', group: 'Toolchain', where: tools, foot: chooseFolder, sections: [
      { title: 'Kick Assembler', items: [
        path('javaPath', 'Java executable', 'Kick Assembler needs Java 8 or later.', 'Choose folder…: the JDK or JRE folder (java is in its bin folder), or the folder with several in it.'),
        path('kickJar', 'KickAss.jar', 'Verify and Build & Run assemble with this jar when it exists.'),
        txt('kickArgs', 'Extra Kick Assembler arguments', '`-vicesymbols` writes a VICE label file next to the PRG.',
          'For every build, a re-assembled program\'s and an Assembler project\'s; an Assembler project can add its own after them (Project → Assembler project). Mimir\'s own check takes the `-define NAME` in them too.'),
      ] },
      { title: '64tass', items: [
        path('tassPath', '64tass', 'Verify and Build & Run assemble a project written for 64tass (Assembler output) with it, and an Assembler project in 64tass is built with it.',
          'The installed app comes with 64tass 1.57.2900 (resources\\64tass in its folder) and uses it unless you pick another.'),
        txt('tassArgs', 'Extra 64tass arguments', '`-Wall` shows more warnings in Problems.', 'Mimir always gives -a -C --cbm-prg, the output and a VICE label file (--vice-labels -l). An Assembler project can add its own after them (Project → Assembler project); Mimir\'s own check takes the `-D NAME=value` in them too.'),
      ] },
      { title: 'Build', items: [
        txt('outDir', 'Output folder', 'The folder in the export\'s folder the build writes the PRG and its VICE labels to.'),
      ] },
    ] },
    { id: 'vice', label: 'VICE & music', group: 'Toolchain', where: tools, foot: chooseFolder, sections: [
      { title: 'VICE', items: [
        path('vicePath', 'VICE emulator (x64sc)', 'Build & Run (F5) starts the program in it when VICE is picked on its arrow (Mimir\'s C64 is picked as it starts). Sindri, Mimir\'s C64 and the C64 look of the Explorer use its ROMs.', 'Choose folder…: the VICE folder (x64sc is in it or in its bin folder).'),
        txt('viceArgs', 'Extra VICE arguments'),
        path('viceQuicksave', 'VICE quicksave snapshot', 'F9 opens the newest. Empty: the one Alt+F11 writes.',
          'Empty: C64SC.vsf (x64sc) or C64.vsf (x64) in VICE\'s settings folder (%APPDATA%\\vice), where Snapshot → Quicksave snapshot (Alt+F11) writes it. The Explorer can open each new one by itself.'),
      ] },
      { title: 'Music', items: [
        sel('musicPlayer', 'Play music blocks in', [['mimir', 'Mimir: its own SID player, in a window of the app'], ['vice', 'VICE: a PRG with a player that calls init and play'], ['deepsid', 'DeepSID (deepsid.chordian.net): the .sid file, online']],
          'Play music (the block\'s right-click menu, the inspector, the command palette) plays the block here.',
          'Mimir (as the setting comes): its own SID player, in a small window over the app, with neither VICE nor the internet: the tune runs in a C64 of Mimir\'s own with the driver VICE is given and is heard through Mimir\'s SID (6581 or 8580). The window has the songs, the tune\'s time, the three voices (each can be muted), the filter and the raster time of play, and can be minimised to a strip.\n'
          + 'VICE: keys 1-9 and 0 start songs $00-$09, + and - the next and the one before, the border shows the raster time of play.\n'
          + 'DeepSID: a window of its own opens with DeepSID, and the .sid the export writes goes to its Load SID, which sends the file to DeepSID\'s server (it keeps it there to play it) and plays it with DeepSID\'s emulator; needs the internet.'),
      ] },
    ] },
    { id: 'debuggers', label: 'Debuggers', group: 'Toolchain', where: tools, foot: chooseFolder, sections: [
      { items: [
        sel('debugger', 'Build & Run in a debugger (Shift+F5)', [['retro', 'Retro Debugger'], ['c64d', 'C64 Debugger']],
          'Shift+F5 builds and verifies as F5 does, then starts the program in this debugger instead of VICE.',
          'It starts the program the way VICE does: RUN, sys <start> with $01 as it starts, or (a program over BASIC\'s work area or the screen) as from VICE\'s monitor; the drive reads the disk first; with the build\'s labels. The debugger loads a copy of the PRG with a little start code next to the program, which does what VICE types.\n'
          + 'Retro Debugger 1.0.0 stops its emulation with a tape on its command line, so a tape is left out (a program that boots from a tape needs C64 Debugger or VICE). A disk it gets in its drive first, and the program after that, as a debugger that was already running gets one; but with its VIC border set to Full or Debug it crashes about every other time it gets a disk, so the disk is then left out and the build log says what to change (in Retro Debugger: Settings → C64 → VIC → VIC Border mode → Normal). C64 Debugger does not start a cartridge (Retro Debugger and VICE do).\n'
          + 'A VICE snapshot is restarted in C64 Debugger: Mimir writes it again as that debugger reads one (VICE 3.1\'s format, as its C64 PAL or C64 NTSC model, which the debugger must be set to), with the disk in it, and passes it to the debugger, a running one too. Retro Debugger does not read VICE\'s snapshots.'),
      ] },
      { title: 'Retro Debugger', items: [
        path('retroDebuggerPath', 'Retro Debugger', 'Its program is C64Debugger.exe. Starts cartridges; leaves out disks and tapes.', 'Choose folder…: the Retro Debugger folder.'),
        txt('retroDebuggerArgs', 'Extra Retro Debugger arguments', '`-layout <id>` starts with that layout, `-unpause` runs the code even when the debugger pauses it.'),
        { id: 'debuggerWait', label: 'Wait before the start (ms)', help: 'Raise it when the screen stays blank: the program started before READY.',
          more: 'Retro Debugger loads the program and jumps to its start this long after it starts (-wait), when the C64 should be at READY. C64 Debugger waits for READY by itself.',
          control: <input id="set-debuggerWait" className="mono" type="number" min={0} max={60000} step={500} value={s.debuggerWait} aria-describedby="set-debuggerWait-help" onChange={e => set('debuggerWait', Math.max(0, Math.min(60000, Math.round(Number(e.target.value) || 0))))} /> },
      ] },
      { title: 'C64 Debugger', items: [
        path('c64DebuggerPath', 'C64 Debugger', 'Its program is C64Debugger.exe. Takes disks and VICE snapshots; no cartridges.', 'Choose folder…: the C64 Debugger folder (C64Debugger.exe is in it).'),
        txt('c64DebuggerArgs', 'Extra C64 Debugger arguments', '`-layout <id>` starts with that layout.'),
      ] },
    ] },
    { id: 'tools', label: 'Packers & editor', group: 'Toolchain', where: tools, foot: chooseFolder, sections: [
      { title: 'Unpacking', items: [
        path('unpackerPath', 'External unpacker (optional)', 'Empty: Sindri, the built-in unpacker, unpacks packed (crunched) PRGs.',
          'Sindri runs the program in an emulated C64, with the ROMs of the VICE in VICE & music (or of another VICE it finds), and reports each layer it peels off. An external unpacker such as unp64 runs instead, on a copy of the PRG in a folder of its own.'),
        txt('unpackerArgs', 'External unpacker arguments', '`{in}` is the packed PRG, `{out}` a name for the result.', 'Without {out} the file it writes is picked up. unp64: {in} · exomizer: desfx -o {out} {in}'),
      ] },
      { title: 'Packing', items: [
        path('exomizerPath', 'Exomizer', 'The Pack view packs with it when Exomizer is chosen there instead of Brokkr, the built-in cruncher. Empty: Brokkr only.',
          'The installed app comes with Exomizer 3.1.1 (resources\\exomizer in its folder) and uses it unless you pick another.'),
      ] },
      { title: 'Editor', items: [
        path('editorPath', 'External editor', 'The Editor button opens the export\'s folder in it, with its first .asm file open.',
          `It exports the project first when it has not been. Empty: the first found of Sublime Text and Visual Studio Code${editorFound}. Choose folder… finds Sublime Text, Visual Studio Code or Notepad++ in the folder; another editor is picked in the file dialog that then opens.`,
          { placeholder: editors[0]?.path ?? 'Sublime Text or Visual Studio Code', extra: editors.map(e => <button key={e.path} type="button" className="btn small" title={`Use ${e.path}`} onClick={() => set('editorPath', e.path)}>{e.name}</button>) }),
        txt('editorArgs', 'External editor arguments', '`{dir}` is the export\'s folder, `{file}` its first .asm file.', 'Sublime Text and Visual Studio Code: {dir} {file} (the folder, with the file open in it) · Notepad++: {file}'),
      ] },
    ] },
    { id: 'ultimate', label: 'C64 Ultimate', group: 'Toolchain', where: desktop ? 'Kept by the app, for every project. A real C64 on the network: Mimir talks to the device\'s web server (its REST API: firmware 3.11 and later of an Ultimate-II+ and Ultimate 64, any of a Commodore 64 Ultimate).' : 'Running outside the desktop app: a C64 Ultimate is reached from the desktop app only.', sections: [
      { items: [
        { id: 'ultimateHost', label: 'Address', help: 'The device\'s IP address or host name, as `192.168.1.64`. Empty: none is set.',
          more: 'A 1541 Ultimate-II+ in a C64\'s cartridge port, an Ultimate 64 or a Commodore 64 Ultimate, on the same network as this computer. The device shows its address in its menu (F2, Network settings; or F1 on the menu\'s first screen). Its web remote control must be on (Network settings → Services).\n'
            + 'With an address set: Build & Run on it (`Alt+F5`, and in the menu on Build & Run\'s arrow) sends the built program, its disk or its cartridge and starts it; the C64 Ultimate window (the title bar\'s button) resets and pauses the C64, puts disk images in its drives, reads its memory into Mimir as a program to take apart, compares it with the program in the window, writes bytes to it and types on its keyboard.\n'
            + 'Find on the network asks every C64 Ultimate on this computer\'s network to answer (UDP port 64); one behind another router does not hear it.',
          control: <div className="field-row"><input id="set-ultimateHost" className="mono" value={s.ultimateHost} placeholder="192.168.1.64" aria-describedby="set-ultimateHost-help" spellCheck={false} onChange={e => { set('ultimateHost', e.target.value); setUltTest(null); }} />
            {desktop && kr && <button type="button" className="btn small" disabled={!!ultBusy || !s.ultimateHost.trim()} onClick={() => void testUltimate()} title="Ask the device at this address what it is, before the address is saved">{ultBusy === 'test' ? 'Asking…' : 'Test'}</button>}
            {desktop && kr && <button type="button" className="btn small" disabled={!!ultBusy} onClick={() => void findUltimate()} title="Ask the local network which C64 Ultimates are on it">{ultBusy === 'find' ? 'Looking…' : 'Find on the network'}</button>}</div>,
          after: <>{ultTest && <small className={ultTest.ok ? 'ok-text' : 'warn-text'} role="status">{ultTest.text}</small>}
            {ultFound && (ultFound.length ? <div className="ult-found" role="list" aria-label="C64 Ultimates found">{ultFound.map(f => <button key={f.id ?? f.address} type="button" role="listitem" className="ult-found-row" title="Use this address" onClick={() => { set('ultimateHost', f.address); setUltFound(null); setUltTest(null); }}><b className="mono">{f.address}</b><span>{ultimateTitle(f)}{f.password ? ' · has a network password' : ''}</span></button>)}</div>
              : <small className="warn-text" role="status">No C64 Ultimate answered on this computer's network. One in another network does not hear the search: give its address.</small>)}</> },
        { id: 'ultimatePassword', label: 'Network password', help: 'Only when the device has one set (its Network settings). Empty: none.',
          more: 'Sent with every call (the header `X-Password`; firmware 3.12 and later). It is kept as typed in the app\'s settings file on this computer, and goes over the network unencrypted, as the device\'s web server takes it.',
          control: <input id="set-ultimatePassword" className="mono" type="password" autoComplete="off" value={s.ultimatePassword} aria-describedby="set-ultimatePassword-help" onChange={e => { set('ultimatePassword', e.target.value); setUltTest(null); }} /> },
      ] },
    ] },
    // the MCP server (spec 13.11)
    { id: 'mcp', label: 'MCP', group: 'Toolchain', where: desktop ? 'Kept by the app, for every project. An AI client on this computer (Claude Code, Codex, Cursor, any MCP client) connects to Mimir and works in the project that is open: it reads the listing, the blocks, the cross-references and the memory, names, comments and marks what it finds, runs the program in Mimir\'s debugger and sees the C64\'s screen, reads, checks, changes and builds an Assembler project\'s files, runs scripts it writes with Mimir\'s script API, and adds the program\'s music and graphics to your library. The MCP tab starts one in a terminal of its own, already connected.' : 'Running outside the desktop app: the MCP server is in the desktop app only.', sections: [
      { items: [
        chk('mcpOn', 'Let AI clients on this computer connect (MCP server)', 'Off: Mimir listens for nothing.',
          'The server listens on this computer only (127.0.0.1): nothing on the network reaches it. A client gives the key below with every call, and a web page in a browser is refused.\n'
          + 'A client gets what the tools give it: the program\'s listing, bytes, names and comments, the debugger\'s state and the C64\'s screen, an Assembler project\'s files, the project\'s name and folder, the song in SidTracker, and Mimir\'s manual; a script it runs reads what a script of the Scripts tab does (the mounted disk and tape, the library, the project\'s scripts). What it reads goes to the AI service the client uses.\n'
          + 'The title bar shows `MCP` while the server is on: a click lists what the clients asked.'),
        sel('mcpAccess', 'What clients may do', [['read', 'Read only'], ['ask', 'Ask before each change'], ['write', 'Change without asking']], 'Ask: Mimir shows the changes a client wants, and makes them when you say yes.',
          'Read only: the tools that change (`annotate`, `asm_write`, `script_block`, `library_add`, `tracker_edit`, `tracker_file`), those that run the program or play the song (`debug`, `build_run`, `tracker_play`) and the one that runs a script (`run_script`) are refused.\n'
          + 'Ask before each change: a dialog lists the names, comments and types the client wants to set, or the lines it wants to write in an Assembler project\'s files, with its reason. Apply makes them (one step to undo), Decline tells the client no. A script block it wants in a source is run first, and the lines its scripts gave are shown the same way. Files it wants to add to the library are shown the same way, drawn as they will be kept, and what it wants to make in SidTracker\'s song with a line for each instrument, pattern and scene.\n'
          + 'Change without asking: they are made at once, and a toast says so.\n'
          + 'With the last two a client also runs the program without asking: it starts Mimir\'s debugger, steps, sets breakpoints, and builds and runs the project in Mimir\'s C64. That changes nothing of the project but its breakpoints. It plays the song in SidTracker without asking too.\n'
          + 'And it runs scripts it writes (JavaScript or Python, with the script API of the Scripts tab) in safe mode, without asking: that changes nothing. The changes a run comes to are made only when the client asks for them, and then as the others: shown first, with the script, or made at once. What a script asks the app to do (an export, a build, a disk mounted) is never done.\n'
          + 'What a client can change: names (labels), line comments, comments above blocks, what bytes are (Mark as) and junk areas; with a script also the program\'s bytes (as patches, listed in Patches); in an Assembler project the sources and notes of its folder. It can add the open program\'s SID music, sprites, charsets and bitmaps to the library, and take nothing out of it. In SidTracker it can make and change the song that is open there; where a song is opened, saved or exported is chosen by you, and a song that is not saved is never put away unasked. It cannot delete or rename files, write batch files, shell scripts or makefiles, write outside the project\'s folder, start other programs (VICE, a real C64) or change settings.'),
        { id: 'mcpPort', label: 'Port', help: 'The server\'s address is `http://127.0.0.1:<port>/mcp`. Change it when another program has the port; the clients then need the new address.',
          control: <input id="set-mcpPort" className="mono" type="number" min={1024} max={65535} value={s.mcpPort} aria-describedby="set-mcpPort-help" onChange={e => set('mcpPort', Math.max(1024, Math.min(65535, Math.round(Number(e.target.value) || 6464))))} /> },
      ], extra: desktop ? <McpSetup on={s.mcpOn} port={s.mcpPort} /> : undefined },
      // the MCP tab's terminal and the client started in it (core mcp-clients.ts)
      { title: 'The MCP tab', items: [
        sel('mcpClient', 'The AI client the MCP tab starts', [['claude', 'Claude Code'], ['codex', 'Codex (OpenAI)'], ['gemini', 'Gemini CLI (Google)'], ['copilot', 'GitHub Copilot CLI'], ['other', 'Other: a command of your own']],
          'The MCP tab, under the listing and under the Assembler\'s code, and beside the song with MCP in SidTracker\'s bar, is a terminal in the project\'s folder with this client started in it and connected to Mimir.',
          'Mimir gives the client its server for that run only: the client\'s own configuration is left as it is. Claude Code gets `--mcp-config` with a file of Mimir\'s, Codex `-c mcp_servers.mimir.url=…` with the key in `MIMIR_MCP_KEY`, Gemini CLI a settings file of Mimir\'s through `GEMINI_CLI_SYSTEM_DEFAULTS_PATH` (its own settings still apply over it) and Copilot CLI `--additional-mcp-config` with a file of Mimir\'s. The files are in the app\'s user data folder, with the key in them.\n'
          + 'The client has to be installed on this computer. The tab says so when it is not found; for Claude Code it has a button that runs Claude Code\'s own installer (`irm https://claude.ai/install.ps1 | iex`) in the terminal.\n'
          + 'The terminal is PowerShell, as the terminal button\'s (VICE and 64tass on PATH, `kickass` for Kick Assembler): when the client ends, its prompt is there. Restart starts the client again, as after a change here, another project or a new key.\n'
          + 'The client asks for nothing it may not do: what Mimir lets clients do (above) holds for it as for any other.'),
        ...(s.mcpClient === 'other'
          ? [txt('mcpClientCommand', 'The command that starts it', 'As typed in PowerShell, in the project\'s folder: `aider --model sonnet`, `& "C:\\Tools\\agent.exe"`.',
            'Mimir\'s server is in its environment: `$env:MIMIR_MCP_URL` (the address), `$env:MIMIR_MCP_KEY` (the key, given as `Authorization: Bearer <key>`) and `$env:MIMIR_MCP_CONFIG` (a file with the server as an `mcpServers` entry, the form Claude Code, Cursor and others read). Give the client those, or connect it once with what the box above shows (Copy as JSON).')]
          : [txt('mcpClientArgs', 'More arguments for it', 'Typed after the client\'s name, as in a terminal: `--model opus`, `--continue`. Empty: none.',
            'They come before what Mimir adds to connect the client. As typed in PowerShell: quote a value with spaces.')]),
      ] },
    ] },
  ];
  const pages = allPages.filter(p => shows(p.id));

  // ---- the search: every word typed is somewhere in the setting, its section or its page ----
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const hitRe = searching ? new RegExp(`(${words.map(escapeRe).join('|')})`, 'gi') : null;
  const matches = (p: Page, sec: Section, it: Item) => {
    const all = [p.group, p.label, sec.title, it.label, it.help, it.more, it.words].filter(Boolean).join(' ').toLowerCase();
    return words.every(w => all.includes(w));
  };
  const found = pages.map(p => ({ p, sections: p.sections.map(sec => ({ sec, items: sec.items.filter(it => matches(p, sec, it)) })).filter(x => x.items.length) }));
  const hits = (id: PageId) => found.find(f => f.p.id === id)!.sections.reduce((n, x) => n + x.items.length, 0);

  /** text with `code` in the code font and the words searched for marked */
  const rich = (t: string): ReactNode => t.split(/`([^`]+)`/).map((part, i) => {
    const marked = hitRe ? part.split(hitRe).map((x, j) => (j % 2 ? <mark key={j} className="set-hit">{x}</mark> : x)) : part;
    return i % 2 ? <code key={i} className="set-code">{marked}</code> : <Fragment key={i}>{marked}</Fragment>;
  });

  const row = (it: Item) => {
    const auto = searching && !!it.more && words.some(w => it.more!.toLowerCase().includes(w));
    const open = auto !== flipped.has(it.id);
    const toggle = () => setFlipped(f => { const n = new Set(f); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; });
    const help = (it.help || it.more) && (
      <div className="set-help" id={`set-${it.id}-help`}>
        {it.help && rich(it.help)}
        {it.more && <>{it.help && ' '}<button type="button" className="linkish set-more-btn" aria-expanded={open} onClick={toggle}>{open ? 'Less' : 'More'}<span className="sr-only"> about {it.label}</span></button></>}
      </div>);
    const more = it.more && open && <div className="set-more">{it.more.split('\n').map((para, i) => <p key={i}>{rich(para)}</p>)}</div>;
    return it.check
      ? <div key={it.id} className="set-row check-row"><label className="check">{it.control}<span className="set-label">{rich(it.label)}</span></label>{help}{more}</div>
      : <div key={it.id} className="field set-row"><label className="set-label" htmlFor={`set-${it.id}`}>{rich(it.label)}</label>{it.control}{it.after}{help}{more}</div>;
  };
  const sections = (list: { sec: Section; items: Item[] }[]) => list.map(({ sec, items }, i) => (
    <section key={sec.title ?? i} className="set-sec">
      {sec.title && <h3>{rich(sec.title)}</h3>}
      <div className={cx(sec.grid && 'set-grid')}>{items.map(row)}</div>
      {sec.note && !searching && <p className="set-note">{sec.note}</p>}
      {!searching && sec.extra}
    </section>));

  const go = (id: PageId) => { setQuery(''); setPage(id); };
  const order = pages.map(p => p.id);
  const navKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = order.indexOf(page);
    const to = e.key === 'ArrowDown' ? order[(i + 1) % order.length] : e.key === 'ArrowUp' ? order[(i - 1 + order.length) % order.length] : e.key === 'Home' ? order[0] : e.key === 'End' ? order[order.length - 1] : null;
    if (!to) return;
    e.preventDefault();
    go(to);
    document.getElementById(`set-tab-${to}`)?.focus();
  };
  const current = pages.find(p => p.id === page)!;

  return (
    <Modal title="Settings" onClose={onClose} className="settings-modal">
      <div className="set-wrap">
        <nav className="set-nav">
          <input ref={searchRef} type="search" className="set-search" placeholder="Search settings" aria-label="Search settings" value={query} spellCheck={false}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
          <div role="tablist" aria-orientation="vertical" aria-label="Settings pages" onKeyDown={navKey}>
            {GROUPS.map(g => <Fragment key={g}>
              <div className="set-group">{g}</div>
              {pages.filter(p => p.group === g).map(p => {
                const n = searching ? hits(p.id) : 0;
                return <button key={p.id} id={`set-tab-${p.id}`} role="tab" type="button" aria-selected={!searching && page === p.id} aria-controls="set-panel" tabIndex={page === p.id ? 0 : -1}
                  className={cx('set-tab', searching && !n && 'dim')} onClick={() => go(p.id)}>
                  <span>{p.label}</span>{searching && n > 0 && <span className="set-count">{n}</span>}</button>;
              })}
            </Fragment>)}
          </div>
        </nav>
        <div className="set-main" id="set-panel" ref={mainRef} role={searching ? 'region' : 'tabpanel'} aria-label={searching ? 'Settings found' : undefined} aria-labelledby={searching ? undefined : `set-tab-${page}`}>
          {searching
            ? (found.some(f => f.sections.length)
              ? found.filter(f => f.sections.length).map(({ p, sections: list }) => (
                <div key={p.id} className="set-found">
                  <button type="button" className="set-crumb" title={`Open ${p.label}`} onClick={() => go(p.id)}>{p.group} › {p.label}</button>
                  {sections(list)}
                </div>))
              : <p className="set-none">No setting matches “{query.trim()}”.</p>)
            : <>
              <header className="set-head"><h2>{current.label}</h2><p>{current.where}</p></header>
              {sections(current.sections.map(sec => ({ sec, items: sec.items })))}
              {current.foot && <p className="set-note set-foot">{current.foot}</p>}
            </>}
        </div>
      </div>
      <div className="modal-foot"><button className="btn ghost" title={`Every setting on every page back to its default${asm ? ' (the project\'s language and main file stay)' : ''}; the code colours of your own slots stay (Save settings keeps it)`} onClick={() => { setS({ ...DEFAULT_SETTINGS }); setPrefs(p => ({ ...DEFAULT_PREFS, codeColors: { ...p.codeColors, scheme: DEFAULT_CODE_COLORS.scheme } })); setAsm(a => a && { ...a, args: '', machine: 'memory' }); }}>Restore defaults</button><span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave(s, prefs, asm)}>Save settings</button></div>
    </Modal>
  );
}
