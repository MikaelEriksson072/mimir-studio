import type { BlockKind, MusicPlayer, OverrideProps, Settings, TypeId } from './types';

/** Classification ids used in the 64 KB type map. */
export const T = {
  NONE: 0, DATA: 1, CODE: 2, BASIC: 3, TEXT: 4, TABLE: 5, LOHI: 6, WORDS: 7,
  SPRITE: 8, CHARSET: 9, BITMAP: 10, SCREEN: 11, MUSIC: 12, FILL: 13, RELOC: 14,
} as const satisfies Record<string, TypeId>;

export type TypeGroup = 'code' | 'basic' | 'gfx' | 'music' | 'table' | 'text' | 'data' | 'fill' | 'reloc';
export interface TypeInfo { key: BlockKind; label: string; group: TypeGroup }

export const TYPE_INFO: Record<Exclude<TypeId, 0>, TypeInfo> = {
  [T.DATA]: { key: 'data', label: 'Data', group: 'data' },
  [T.CODE]: { key: 'code', label: 'Code', group: 'code' },
  [T.BASIC]: { key: 'basic', label: 'BASIC', group: 'basic' },
  [T.TEXT]: { key: 'text', label: 'Text', group: 'text' },
  [T.TABLE]: { key: 'table', label: 'Table', group: 'table' },
  [T.LOHI]: { key: 'lohi', label: 'Lo/Hi table', group: 'table' },
  [T.WORDS]: { key: 'words', label: 'Word table', group: 'table' },
  [T.SPRITE]: { key: 'sprite', label: 'Sprites', group: 'gfx' },
  [T.CHARSET]: { key: 'charset', label: 'Charset', group: 'gfx' },
  [T.BITMAP]: { key: 'bitmap', label: 'Bitmap', group: 'gfx' },
  [T.SCREEN]: { key: 'screen', label: 'Screen matrix', group: 'gfx' },
  [T.MUSIC]: { key: 'music', label: 'Music (SID)', group: 'music' },
  [T.FILL]: { key: 'fill', label: 'Fill', group: 'fill' },
  // where a relocated block is loaded (8.1b): what its bytes are, the blocks where they run say
  [T.RELOC]: { key: 'reloc', label: 'Relocated', group: 'reloc' },
};

export const TYPE_BY_KEY = Object.fromEntries(
  Object.entries(TYPE_INFO).map(([id, i]) => [i.key, +id]),
) as Record<BlockKind, Exclude<TypeId, 0>>;

/** Type info for a block kind (blocks carry the string kind, the type map the id). */
export const kindInfo = (k: BlockKind): TypeInfo => TYPE_INFO[TYPE_BY_KEY[k]];

/** Type info for a type-map id; ids outside the table count as data. */
export const typeInfo = (t: number): TypeInfo => TYPE_INFO[t as Exclude<TypeId, 0>] ?? TYPE_INFO[T.DATA];

export interface MarkAs { id: string; label: string; key?: string; type: Exclude<TypeId, 0>; props?: OverrideProps }

/** User-facing "Mark as" choices -> type + props. */
export const MARK_AS: MarkAs[] = [
  { id: 'code', label: 'Code', key: 'C', type: T.CODE },
  { id: 'bytes', label: 'Bytes (.byte)', key: 'D', type: T.DATA },
  { id: 'words', label: 'Words (.word)', key: 'W', type: T.WORDS },
  { id: 'text', label: 'Text (PETSCII)', key: 'T', type: T.TEXT, props: { enc: 'petscii' } },
  { id: 'textsc', label: 'Text (screen codes)', type: T.TEXT, props: { enc: 'screen' } },
  { id: 'textmix', label: 'Text (PETSCII, mixed case)', type: T.TEXT, props: { enc: 'petscii-mixed' } },
  { id: 'textscmix', label: 'Text (screen codes, mixed case)', type: T.TEXT, props: { enc: 'screen-mixed' } },
  { id: 'table', label: 'Table (curve/values)', type: T.TABLE, props: { sub: 'table' } },
  // a table of the C64's colours (what the analysis finds where bytes are stored to the VIC's colour registers): the
  // listing draws it as its colours, a row each line, and the Inspector plays its rows
  { id: 'colours', label: 'Colour table', type: T.TABLE, props: { sub: 'colors' } },
  { id: 'sprite', label: 'Sprite data', type: T.SPRITE },
  { id: 'charset', label: 'Charset', type: T.CHARSET },
  { id: 'bitmap', label: 'Bitmap', type: T.BITMAP },
  { id: 'screen', label: 'Screen matrix', type: T.SCREEN },
  { id: 'music', label: 'Music (SID binary)', type: T.MUSIC },
  { id: 'fill', label: 'Fill', type: T.FILL },
];

/** "Mark as" id -> override type stored in the project. */
export const MARK_TYPE: Record<string, BlockKind> = {
  code: 'code', bytes: 'data', words: 'words', text: 'text', textsc: 'text', textmix: 'text', textscmix: 'text', table: 'table', colours: 'table',
  sprite: 'sprite', charset: 'charset', bitmap: 'bitmap', screen: 'screen', music: 'music', fill: 'fill',
};

export const DEFAULT_SETTINGS: Settings = {
  // analysis
  illegal: true, detectMusic: true, detectGfx: true, detectText: true, bankTracking: true, snapshotZeroPage: false, codeIslands: true, deepAnalysis: false, nameRoutines: true,
  // output
  assembler: 'kick', mnemonicCase: 'lower', hexCase: 'lower', bytesPerRow: 8, indent: 8, commentCol: 40,
  basicUpstart: true, hwInclude: 'import', hwComments: true, musicAsSid: true, gfxBinary: true, addrComments: false, notesFormat: 'html', cartOneSource: false,
  // toolchain (used by the Electron main process and the CLI)
  javaPath: 'java', kickJar: 'C:\\C64\\KickAssembler\\KickAss.jar', vicePath: 'C:\\C64\\VICE\\bin\\x64sc.exe',
  outDir: 'out', kickArgs: '-vicesymbols -showmem', viceArgs: '-autostartprgmode 1',
  // 64tass (empty: the one the installed app comes with) and its arguments besides Mimir's own
  tassPath: '', tassArgs: '',
  // an external unpacker for packed PRGs (unp64; empty: Sindri, the built-in one): its path and arguments ({in} the packed PRG,
  // {out} the result)
  unpackerPath: '', unpackerArgs: '{in}',
  // Exomizer 3 for the Pack view (the installed app comes with one)
  exomizerPath: '',
  // VICE's quicksave snapshot (empty: the one VICE writes in its settings folder)
  viceQuicksave: '',
  // the external editor for the export (empty: the first found of Sublime Text and Visual Studio Code); {dir} the
  // export's folder, {file} its first .asm file
  editorPath: '', editorArgs: '{dir} {file}',
  // a music block plays in Mimir's own SID player, as it comes, or in VICE or in DeepSID (online)
  musicPlayer: 'mimir',
  // Build & Run in a debugger (Shift+F5): Retro Debugger or C64 Debugger, where they are; Retro Debugger loads the
  // program 3 s after it starts, when the C64 is at READY
  debugger: 'retro', retroDebuggerPath: '', retroDebuggerArgs: '', c64DebuggerPath: '', c64DebuggerArgs: '', debuggerWait: 3000,
  // the library's folder (empty: Mimir\Library in the documents folder)
  libraryDir: '',
  // the library's bitmaps as Koala Painter pictures (multicolour) and Art Studio ones (hires)
  bitmapFormatMc: 'koala', bitmapFormatHires: 'art',
  // a C64 Ultimate on the network: none until its address is set
  ultimateHost: '', ultimatePassword: '',
  // the MCP server for AI clients (spec 13.11): off until it is switched on; changes are asked about; port 6464
  // (6502 and 6510 are VICE's monitors)
  mcpOn: false, mcpAccess: 'ask', mcpPort: 6464,
  // the MCP tab's client: Claude Code, as it is started, with no arguments of the user's
  mcpClient: 'claude', mcpClientArgs: '', mcpClientCommand: '',
  // the window opens where it was on the same screens
  rememberWindow: true,
  // files are opened and mounted with Mimir's own picker
  filePicker: 'mimir',
};

/** where music plays (Settings.musicPlayer), each as it is named: Mimir's own SID player first */
export const MUSIC_PLAYERS: readonly MusicPlayer[] = ['mimir', 'vice', 'deepsid'];
export const musicPlayerName = (p: MusicPlayer): 'Mimir' | 'VICE' | 'DeepSID' => (p === 'mimir' ? 'Mimir' : p === 'deepsid' ? 'DeepSID' : 'VICE');
/** a setting read as one of them (Mimir's own, as the setting comes, when it is none) */
export const musicPlayer = (v: unknown): MusicPlayer => (v === 'vice' || v === 'deepsid' ? v : 'mimir');

export const TOOLCHAIN_KEYS = ['javaPath', 'kickJar', 'vicePath', 'outDir', 'kickArgs', 'tassPath', 'tassArgs', 'viceArgs', 'unpackerPath', 'unpackerArgs', 'exomizerPath', 'viceQuicksave', 'editorPath', 'editorArgs', 'musicPlayer', 'debugger', 'retroDebuggerPath', 'retroDebuggerArgs', 'c64DebuggerPath', 'c64DebuggerArgs', 'debuggerWait', 'libraryDir', 'bitmapFormatMc', 'bitmapFormatHires', 'ultimateHost', 'ultimatePassword', 'mcpOn', 'mcpAccess', 'mcpPort', 'mcpClient', 'mcpClientArgs', 'mcpClientCommand', 'rememberWindow', 'filePicker'] as const;
