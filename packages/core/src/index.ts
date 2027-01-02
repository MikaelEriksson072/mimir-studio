/* @mimir/core — pure TypeScript, no DOM, no I/O. Runs in the analysis
 * worker, the renderer, Node tests and the CLI. Node-only helpers that
 * spawn the toolchain live in '@mimir/core/node'. */
export * from './types';
export { T, TYPE_INFO, TYPE_BY_KEY, MARK_AS, MARK_TYPE, DEFAULT_SETTINGS, TOOLCHAIN_KEYS, MUSIC_PLAYERS, musicPlayer, musicPlayerName, kindInfo, typeInfo } from './model';
export type { TypeGroup, TypeInfo, MarkAs } from './model';
export { h2, h4, $2, $4, word } from './util/hex';

export { OPC, ENC, MODE_LEN, KICK_ILLEGAL, TASS_ENC, TASS_NAMES, tassName } from './cpu/opcodes';
export { undocumentedOpcode, undocumentedText, type UndocumentedInfo } from './cpu/undocumented';
export { cyclesWords, flagStrip, FLAG_NAMES, FLAGS, instructionText, mnemonicInfo, MODE_NAMES, modeShape, opcodeInfo, opcodesOf, operandMode, type Flag, type InstructionInfo } from './cpu/instructions';
export type { OpcodeInfo, AddrMode, Flow, Access } from './cpu/opcodes';
export { decode } from './cpu/decode';
export type { Decoded } from './cpu/decode';
export { branchTarget, cyclePath, cycleText, instructionCycles, opcodeCycles, type CycleBranch, type CyclePath, type Cycles, type CycleStep } from './cpu/cycles';

export { SYM, hwSymbol, isIO, DebugNames, namesWith, usedName } from './c64/symbols';
export { ioRegister, ioRegisterHead, ioRegisterMarkdown, bitsText, fieldValue, storedValue, storedLoad, callRegs, listingStoredValue, listingPrior, asmPriorIns, type CallRegs, type HwRegister, type HwBits, type IoChip, type PriorIns } from './c64/ioregs';
export { hwInfo, hwInfoAt, hwVector, hwRoutine, routineCall, hwHead, hwMarkdown, hwContext, regValue, vectorWritten, type HwInfo, type HwVector, type HwRoutine, type RoutineReg, type HwContext } from './c64/hwinfo';
export * from './c64/memconfig';
export { PETSCII_CONTROLS, petsciiControl, TEXT_ENCODINGS, textEncoding, type PetsciiControl, type TextEncodingInfo } from './c64/text';
export { parseBasic, BASIC_TOKENS } from './c64/basic';
export { parsePrg, makePrg, overwritesSystemArea, coversReadyScreen, startsFromMonitor, SYSTEM_AREA, READY_SCREEN, START_STUB } from './c64/prg';
export { debuggerStart, DRIVE_INIT, startCode, type DebuggerStart, type DebuggerVia } from './c64/debugger-start';
export type { IoStep, StartIo } from '@mimir/sindri';
export { debugInfoFile, debugSources, viceLabels, type DebugInfo, type DebugSource, type DebugWatch, type DebugWatchFormat } from './c64/debugger-dbg';
export {
  clipRanges, findInMemory, loadedRanges, MAX_MATCHES, monitorChar, monitorHexOf, monitorLine, monitorPrefix, monitorRows, monitorText, monitorTextOf, MONITOR_PER_ROW, MONITOR_ROW, nextZero, parseMonitorCommand,
  petsciiToScreen, textLabel, TEXT_LABEL_MAX, type FindAs, type MemoryMatch, type MonitorChar, type MonitorCommand, type MonitorLineOpts, type MonitorMode, type MonitorPerRow, type MonitorRange, type MonitorRow,
} from './c64/monitor';
export { MIMIR_MODULE, packPixels, readMimirSnapshot, snapshotNote, snapshotNoteOf, unpackPixels, withMimirState, withSnapshotNote, writeSnapshot, type MimirSnapshot, type SnapshotNote, type SnapshotParts } from './c64/vsf-mimir';
export { snapshotForC64Debugger, type DebuggerSnapshot, type DebuggerSnapshotOptions } from './c64/vsf-c64d';
export { isVsf, openC64File, parseVsf, patchSnapshot, snapshotConfig, snapshotVicBank, SNAPSHOT_LOAD, SNAPSHOT_ZP_LOAD, type OpenedFile, type OpenOptions, type Snapshot, type SnapshotVic, type VsfModule } from './c64/vsf';
export { baCycles, badCycles, baRuns, VicLineLog, type VicLineUse } from './c64/vic-lines';
export { lineGfxMode, lineGfxOf, lineGfxText, type VicLineGfx } from './c64/vic-line-gfx';
export { CycleLog, CYCLE_KINDS, cycleKind, cycleLines, cycleSay, cpuCycleAt, cpuCycleRole, CPU_WORDS, VIC_WORDS, type CpuCycle, type CycleKind, type CycleSay, type VicCycles } from './c64/vic-cycles';
export { putWrite, regsPlayed, regsRead, regsSummary, VIC_NOW_REGS, VIC_REG_COUNT, type VicNow, type VicRegsAt } from './c64/vic-regs';
export { C64Past, PAST_BUDGET, type PastInput, type PastMark } from './c64/time-travel';
export { loadStopChoices, loadStopText, MediaLog, MEDIA_SLICE, mediaSeconds, sameLoadStop, type LoadStop, type MediaCall, type MediaChange, type MediaDisk, type MediaSector, type MediaTapeSpan, type MediaTimeline } from './c64/media-log';
export { LoadFlow, type MediaMem } from './c64/load-flow';
export { MAX_SHOTS, MediaShots, packScreen, shotPixel, type MediaShot } from './c64/media-shots';
export { DRIVE_CPU_PARTS, DRIVE_CPU_WORDS, driveCodeBytes, driveCodeLines, driveCodeText, driveCpuPart, driveOperandNote, type DriveCodeLine, type DriveCodeSnap, type DriveCpuPart } from './c64/drive-cpu';
export { busLineText, driveLiveLines, driveNow, drivePeek, liveSpan, type BusLine, type DriveLiveLine, type DriveNow } from './c64/drive-live';
export { beamPixel, pixelBeam, snapshotVicState, vicScreen, vicState, VIC_SCREEN, type RasterBeam, type VicWriteMark, type VicSpriteShow, type VicMode, type VicScreen, type VicSprite, type VicState } from './c64/vicscreen';
export { VicBeam, vicFrame, VIC_BANK, type VicWrite, type VicCarry, type VicSpriteCarry, type VicMemory } from './c64/vic-beam';
export { SidChip, SID_MODELS, sidModel, type SidModel, type SidOptions } from './c64/sid-chip';
export {
  bankFiles, bootBank, cartMode, cartModeName, cartridgeSource, chipAddress, chipFromPrg, chipName, chipTypeName, compareCrt, crtBanks, crtBase, crtMode, crtOffsetText, crtOutputName, crtSourceName, crtTypeName, CRT_TYPES, projectCartMode,
  cartImageLines, cartLineText, describeCrt, isCrt, makeCrt, openCartridge, parseCrt, rebuildCrt, repairCrt, type CartLine, type CartSourceOptions, type ChipFile, type Crt, type CrtChip,
} from './c64/crt';
export { d64FileName, diskSectors, isDiskImage, looseChains, makeD64, parseD64, pastEndText, petsciiName, readD64File, sectorOwners, sectorsOnTrack, writeDiskFile, type D64File, type D64FileType, type D64Image, type LooseChain, type SectorOwner } from './c64/d64';
export { nextSides, releaseOrder } from './c64/sides';
export { C64_BACKGROUND, C64_BORDER, C64_TEXT, directoryProgram, directoryProgramOf, directoryScreen, listScreen, screenRowText, type DirPart, type DirScreen, type DirScreenRow } from './c64/dirlist';
export { tapeDirectory, tapeDirEntry, tapeScreen, type TapeDirEntry, type TapePart, type TapeScreen } from './c64/tapelist';
export { PIRATESLAYER_SIGNATURE, pirateSlayerFileList, pirateSlayerFileName, pirateSlayerPrg, readPirateSlayerDisk, type PirateSlayerBoot, type PirateSlayerDisk, type PirateSlayerFile, type PirateSlayerKey, type PirateSlayerVersion } from './c64/pirateslayer';
export { paraProtectFileList, paraProtectFileName, paraProtectPrg, readParaProtectDisk, type ParaProtectBoot, type ParaProtectDisk, type ParaProtectFile, type ParaProtectKind, type ParaProtectRequest, type ParaProtectStepping } from './c64/paraprotect';
export { keyTrack, keyTrackChecks, repairKeyTrack } from './c64/keytrack';
export { diskSpeedFileList, diskSpeedPrg, readDiskSpeedDisk, type DiskSpeedDisk, type DiskSpeedFile, type DiskSpeedSector } from './c64/diskspeed';
export { isTap, makeTap, readTape, replaceTapeFile, tapeBoot, tapeFileName, tapeToolRle, tapeToolScript, tapPulses, TAPE_CLOCK, type TapeFile, type TapeFileType, type TapeFormat, type TapeImage, type TapeUnknown, type TapPulses } from './c64/tap';
export { isT64, makeT64, readT64, t64Info, writeT64, type T64Entry, type T64Info } from './c64/t64';
export { readSpindleDisk, spinChunkName, spinScript, type SpindleChunk, type SpindleDisk, type SpindleJob } from './c64/spindle-disk';
export { BOOZE_CRUNCHER, boozeFileList, boozeFileName, readBoozeDisk, unpackByteBoozer1, unpackByteBoozer2, type BoozeCruncher, type BoozeDisk, type BoozeFile, type BoozeUnpacked } from './c64/booze-disk';
export { readSparkleDisk, sparkleBlockOrder, sparkleChunkName, sparkleChunkPrg, sparkleCount, sparkleScript, type SparkleBundle, type SparkleChunk, type SparkleCountCode, type SparkleDisk, type SparkleItems, type SparkleStored } from './c64/sparkle-disk';
export {
  COVERT_PACKER, COVERT_RAW_AT, covertCallText, covertDiskFile, covertFileName, covertFilePrg, covertScript, covertScriptText, covertSummary, covertUnpackedName, maked64DiskName, maked64Text, readCovertDisk,
  unpackCovertExomizer, unpackCovertExomizer3Raw, unpackCovertFile, unpackCovertPucrunch,
  type CovertCall, type CovertDisk, type CovertEntry, type CovertFile, type CovertPacker, type CovertScript, type CovertTool, type CovertUnpacked,
} from './c64/covert-disk';
export { cc1541Script, cc1541Text, KRILL_EXOMIZER_PROTOCOLS, KRILL_PACKER, krillCallRegs, krillCallText, krillDiskPrg, krillFileName, krillFilePrg, krillFileTs, krillPackerName, krillTableEntries, krillUnpackedName, readKrillDisk, unpackKrillDoynax, unpackKrillExomizer, unpackKrillTinyCrunch, unpackKrillZx0, type KrillCall, type KrillDisk, type KrillEntry, type KrillFile, type KrillPacker, type KrillReg, type KrillRegs, type KrillUnpacked } from './c64/krill-disk';
export { IFFL_ENTRIES, IFFL_PACKER, IFFL_TABLE, ifflPartName, ifflPieceName, ifflPiecePrg, readIffl, readIfflDisk, unpackIfflPart, type IfflDisk, type IfflFile, type IfflPacker, type IfflPart, type IfflPiece } from './c64/iffl-disk';
export { c1541Name, DLOC_BASE, DLOC_ROUTINE, dlocCallText, dlocFileName, dlocFilePrg, dlocScript, dlocScriptText, dlocSummary, dlocUnpackedName, readDlocDisk, unpackDlocBoot, unpackDlocFile, unpackZx0, type DlocBoot, type DlocCall, type DlocDisk, type DlocEntry, type DlocFile, type DlocName, type DlocRoutine, type DlocScript, type DlocUnpacked } from './c64/dloc-disk';
export { BITFIRE_VERSION, bitfireFileName, d64writeScript, readBitfireDisk, unpackBitnax, unpackDali, type BitfireDisk, type BitfireFile, type BitfireFormat, type BitfireUnpacked } from './c64/bitfire-disk';
export { isPsidAddress, makePsid, moreSidsOf, parsePsid } from './c64/psid';
export { filesSids, MORE_SIDS_MAX, pickedSids, prgSids, programSids, sidsPick, viceArgsWithSids, viceSidArgs, type SidsPick } from './c64/program-sids';
export { TunePlayer, tuneLines, type TunePlayerOptions, type TunePlayTime } from './c64/tune-player';
export { sidPlayer, musicPlayData, musicSidFile, type SidPlayer, type SidPlayerOptions, type MusicPlayData, type MusicPlayDigi } from './c64/sidplayer';
export {
  findPictureColors, flatColors, picture, pictureData, pictureFormatName, pictureFormatOf, pictureFromData, PICTURE_FORMATS, PICTURE_FORMATS_HIRES, PICTURE_FORMATS_MC, PICTURE_INFO, PICTURE_READS, readPicture, writePicture,
  type C64Picture, type PictureColors, type PictureColorsAt, type PictureFormat, type PictureFormatInfo,
} from './c64/pictures';
export { findBitmapColors, findColorRams, findScreens, type ColorsBy, type ColorsFound } from './c64/picture-colors';
export { drawPicture, shotBorder, shotCharsAt, shotHires, shotMulticolor, shotOffText, shotPictures, shotPng, shotSource, SHOT_LOAD, type ScreenShot, type ShotPicture } from './c64/screen-shot';
export { crc32, pngIndexed, zlibDeflate } from './c64/png';
export { picturesApi, PICTURE_FILE_FORMATS, type PicturesContext } from './script-pictures';
export { artStudioPicture, ART_STUDIO_LOAD, BITMAP_SIZE, gfxSource, koalaPicture, KOALA_LOAD, SCREEN_SIZE, type GfxFileColors, type GfxFileKind } from './c64/gfxfiles';
export { findPetsciiAnims, type PetsciiAnim, type PetsciiFrame, type PetsciiPlayer, type PetsciiSequence } from './c64/petscii-anim';
export { findStorePlayers, readStoreStream, spindleStoreAnims, storePagesText, storePlayerAt, storeStreamStarts, type SpindleStoreAnim, type StoreAnim, type StorePlayer } from './c64/store-anim';
export type { PsidInfo } from './c64/psid';

export { findBlock } from './analyze';
export { goneCounts, isFault, isProblem } from './analyze/deep';
// a cartridge's banks analysed, rendered and verified as spaces of their own (13.9b); one space goes to the engine as it is
export { exportGroup, joinSources, type GroupExport } from './group-export';
export { analyze, bankAddr, fileSpaces, type SpaceCache, render, SPACE, spaceAddr, spaceFiles, spaceLines, spaceOf, spaceRender, spaceView, splitProject, verify } from './spaces';
export { crunch as spindleCrunch, type PackItem } from './spindle/pack';
export { spindleDisk, spindleText, SPINDLE_DIR_LINES, SPINDLE_KNOCK, type CrunchCache, type SpindleBlock, type SpindleDiskOptions, type SpindleImage, type SpindleLoadSize, type SpindleSector, type SpindleSectorUse } from './spindle/disk';
export { newSpindle, newSpindleSide, spindleFileName, spindleHasAddress, spindleMemory, spindleOutput, spindlePageProblem, spindlePaths, spindlePicture, spindlePiece, spindlePlan, spindleRenamed, spindleRoom, spindleSourceNotes, spindleTitle, tidySpindle, SPINDLE_DEFAULTS, SPINDLE_FILES_MAX, SPINDLE_LOADS_MAX, SPINDLE_PROGRAM, SPINDLE_SIDES_MAX, type SpindleBytes, type SpindleFile, type SpindleLoad, type SpindleNote, type SpindlePlan, type SpindlePlanFile, type SpindlePlanLoad, type SpindleProject, type SpindleRead, type SpindleSide } from './spindle/project';
export { spindleArt } from './spindle/art';
export { spindleAddDos } from './spindle/dos';
export { spindleCheck, spindleFront, spindleIsHere } from './spindle/debug';
export { spindleDemo, SPINDLE_DEMO } from './spindle/demo';
export { readSpinScript, spinLoadScript } from './spindle/script';
export { spindleCall, spindleImport, spindleInclude, spindleNames, SPINDLE_FILE_MARK, SPINDLE_MACROS, type SpindleIncludeSide, type SpindleMacro, type SpindleNames } from './spindle/include';
export { spindleBoot, spindleC64, spindleLoadTimes, type SpindleLoadTime } from './spindle/run';
// a cartridge as an Assembler project's result (spec 10.7, Cartridge)
export { CART_PROFILES, cartBanks, cartHasBasic, cartProfile, isCartProfile, type CartProfile, type CartProfileKey } from './cart-project/profiles';
export {
  CART_ALIGNS, CART_DEFAULTS, CART_ITEMS_MAX, CART_OWN, CART_PROGRAM, CART_ROLES, cartBootOf, cartFileName, cartHasAddress, cartIsSource, cartOfProgram, cartOutputFile, cartOutputName, cartPaths, cartPlan, cartRenamed, cartResourceId, cartRunsInRam, cartStems, cartTitle, cartUsed, newCart, tidyCart,
  type CartBytes, type CartForm, type CartNote, type CartOf, type CartPack, type CartPlacement, type CartPlan, type CartPlanItem, type CartProject, type CartRead, type CartResource, type CartRole, type CartRoutinesAt, type CartSpan, type CartWindow,
} from './cart-project/project';
export { CART_FILE_MARK, CART_MACROS, cartCall, cartImport, cartInclude, cartMacrosOf, cartNames, cartNamesIn, cartUses, type CartIncludeIn, type CartMacro, type CartName } from './cart-project/include';
export { CART_ZP_BYTES } from './cart-project/runtime';
export { cartBytesOf, cartFileText, cartLabels, cartLabelsOf, cartPacker, cartSettle, type CartSettled } from './cart-project/work';
export { CART_FILES, CART_HOMES, cartFoundation, type CartFoundation, type CartHome } from './cart-project/foundation';
export { cartBetween, cartC64, cartFront, cartIsHere, cartParts, cartSpaces, type CartPart, type CartSpaces } from './cart-project/debug';
export { spindleCondition, spindleLabel, spindleName, spindleRoutines, spindleScript } from './analyze/spindle';
export { boozeLine, boozeScript } from './analyze/booze';
export { krillLoads, krillScriptText, type KrillLoad } from './analyze/krill';
export { validLabel, type RenderOptions } from './render/kick';
export { applyZpPairs, zpPairable } from './zp-pairs';
export { addJunk, junkAt, junkIn, junkPlan, removeJunk, type JunkPlan } from './junk';
export { refsShown, removeViewOffset, setViewOffset, shiftText, shownAddress, shownLabelName, shownTarget, usableViewOffsets, viewOffsetAt, viewOffsetFit, viewOffsetProblem } from './viewoffsets';
export { lineText, kickMnemonic, lineMnemonic, TOP_LEVEL_DIRECTIVES } from './render/lines';
export type { LineTextSettings } from './render/lines';
export { hardwareInclude, hardwareNames } from './render/include';
// the assemblers the source can be written for (spec 11.8)
export { ASSEMBLERS, asmMnemonic, assemblerOf, forcedMnemonic, guessAssembler, isLabelDefinition, isTass, labelFor, TASS_FIXED_ARGS, type AssemblerInfo } from './render/dialect';

export { assemble, importPath, type AssembleOptions } from './verify/kick-subset-assembler';
export { assembleTass } from './verify/tass-subset-assembler';
export { TASS_ALL_MNEMONICS, TASS_CPU_MNEMONICS, tassCpu, type TassCpu } from './verify/tass-cpu';
export { comparePrg } from './verify/verify';
export { parseKickOutput } from './verify/kick-output';
export { parseTassOutput } from './verify/tass-output';

export { DEMO_FONT, makeDemo } from './demo';
export type { DemoProgram } from './demo';
export { makeShowcase, showcaseProject, type ShowcaseProgram } from './showcase';
// bytes the program copies elsewhere to run there (8.1b)
export { addReloc, codeWhereLoaded, fileBytesIn, loadAddress, loadRange, moveKeys, moveReloc, relocAt, relocLoadedAt, relocProblem, removeReloc, type RelocKeys } from './relocs';
export { FORMATTABLE, formatOverride, gfxToData, keepCutTypes, lineMove, markIdOf, markOverride, mergeOverride, mergeRange, moveBlockKeys, moveBytes, moveFrom, resizeBlock, splitBlock, type BlockMerge, type BlockResize, type BlockSplit, type ByteMove, type GfxUnmark, type MarkMerge, type RangeMerge } from './edit';
export { createProject, trackerInfo, demoProject, PROJECT_EXT, projectFileName, isProjectFile, opensAsProject, serializeProject, deserializeProject, projectNameFor, withId, newId, b64enc, b64dec, tidyOrigin, tidyMedia, sameMedia, MEDIA_MAX, tidyDriveBreaks } from './project';
export { buildScripts, BUILD_SCRIPTS, builtCartridge, cartBuild, cartridgeFiles, expectedCartridge, readme, projectScripts, projectTextFiles, templateScripts, exportFiles, type CartBuild } from './export';
export {
  BUILT_IN_TEMPLATES, builtInTemplate, fillTemplate, newTemplateName, originalTemplate, placeholdersIn, readTemplate, readTemplateLibrary, renderTemplate,
  scriptEol, sfxEntry, TEMPLATE_PLACEHOLDERS, templateText, templateValues, type BuildTarget, type TemplateValues,
} from './build-template';
export { SCRIPT_TEMPLATES, templateSource, type ScriptTemplate } from './script-templates';
export { JS_TEMPLATES } from './script-templates-js';
export { PY_TEMPLATES } from './script-templates-py';
export { ANIM_JS, ANIM_PY, ANIM_SHIP } from './sprite-anims';
export { CHAR_ANIM_JS, CHAR_ANIM_PY } from './char-anims';
export { BITMAP_ANIM_JS, BITMAP_ANIM_PY } from './bitmap-anims';
export { SCREEN_ANIM_JS, SCREEN_ANIM_PY } from './screen-anims';
export { asmOfLang, assembleIn, codeLabels, codeLines, codeOfLine, commentAt, definedNames, LANG_TITLE, langIs, langOf, LANGS, lineComment, needsTassCpu, setsItsPlace, splitLabel, startsInBlockComment, usedWords, withoutComment } from './code-lang';
export { asmDebugSources, asmMachineMemory } from './asm-project';
export { ASM_MAKE, ASM_NEW_KINDS, asmFileKind, asmMakefile, asmMakeProblems, asmNewFileName, asmNewFilePath, asmNewFileText, asmRelDir, type AsmFileKind, type AsmMakeProblem, type AsmNewFileInfo, type AsmNewKind, type AsmNewKindInfo, type AsmTools } from './asm-files';
export { ASM_SOURCE, ASM_TEXT, asmAddrOf, asmLineSpans, asmPlaceAt, type AsmLineSpan, asmArgCpu, asmArgDefines, asmArgLibdirs, asmCallSite, type AsmKeptAt, type AsmPlaces, asmMacroAt, asmMacroAddrs, type AsmMacroPlace, asmDropPath, asmEndText, asmTemplate, asmLineAt, asmRunLineAt, asmRunOf, asmDriveCode, DRIVE_RAM_END, type AsmDriveBlock, type AsmDriveRow, asmMachine, asmStartLine, asmProgram, checkAsm, dataFiles, importsOf, mainFile, sourceLang, type AsmCheck, type AsmProblem, type AsmProgram } from './asm-project';
export { asmWriteBytes, type AsmByteChange, type AsmWriteBack } from './asm-write';
export { asmCode, asmLineCycles, asmLinesRange } from './asm-cycles';
export { asmNameRefs, asmNames, asmRenameProblem, type AsmNameAt } from './asm-names';
export { ASM_EXPORT_FORMATS, asmDataAt, asmExport, asmExportData, asmExportFile, asmExportKinds, asmExportProgram, asmExportRange, asmOneSource, asmOneSourceSame, BASIC_AREA, exportName, joinedParts, type AsmExportFormat, type AsmExportKind, type AsmExportPart, type AsmExportSource } from './asm-export';
export {
  ASM_IMPORT_PICTURES, asmImportChoices, asmImportDefault, asmImportImageFiles, asmImportInfo, asmImportInMain, asmImportPlan, asmImportProgram, asmImportProgramFiles, importNumber, parseImportBasic, parseImportBytes, parseImportC, parseImportHex, parseImportLabels,
  type AsmImageFile, type AsmImportAs, type AsmImportChoice, type AsmImportContext, type AsmImportedProgram, type AsmImportFile, type AsmImportInfo, type AsmImportItem, type AsmImportKind, type AsmImportOut, type AsmImportPick, type AsmImportSrc,
} from './asm-import';
export { ASM_DISK_INFO, asmDiskBlocks, asmDiskBytes, asmDiskDefaults, asmDiskImage, asmDiskName, asmDiskNameProblem, asmDiskSids, asmOnProjectDisk, asmProjectDisk, type AsmDiskFile, type AsmDiskHow, type AsmDiskType, type AsmProjectDisk } from './asm-disk';
export { asmCallLines, asmKernalHeader, asmKernalLabel, inJumpTable, kernalCalls } from './asm-calls';
export { C64_RGB, rgbCharset, rgbPicture, rgbSprites, type Rgba, type RgbCells } from './c64/rgb-picture';
export {
  CONV_DEFAULTS, CONV_DITHERS, CONV_FITS, CONV_FORMATS, CONV_FORMAT_LIST, CONV_METRICS, CONV_MODES, CONV_MODE_LIST, CONV_PALETTES, convAim, convArea, convColors, convertPicture, convFile, convFileName, convFormatName, convFormatsOf, convFrames, convRgba, isConvPalette, ownPalette, placed, screenFrame,
  type Colors16, type ConvArea, type ConvBase, type ConvDither, type ConvFit, type ConvFormat, type ConvFormatInfo, type ConvFrame, type ConvMetric, type ConvMode, type ConvModeInfo, type ConvOptions, type ConvPalette, type ConvPicture, type ConvPlace, type ConvResult,
} from './c64/picture-convert';
export { convertSprites, MAT_LINE, matEmpty, matFrame, matMaxCols, matMaxRows, matOwn, matPixels, matRgba, matShape, matSize, matSprite, MOVED_SIZES, SPRITE_DEFAULTS, spriteAim, spriteOptions, wholeMoved, wholePlace, type MatShape, type SpriteMat, type SpriteOptions, type SpriteResult } from './c64/picture-sprites';
export { matRowColours } from './c64/sprite-mat';
export { CHAR_COLS, CHAR_DEFAULTS, CHAR_MODE_LIST, CHAR_MODES, CHAR_ROWS, charAim, charFrame, charOptions, charPixels, charRgba, charsetRgba, convertChars, type CharMode, type CharOptions, type CharPicture, type CharResult } from './c64/picture-chars';
export {
  BORDER_DEFAULTS, BORDER_SIZES, borderAim, borderBusy, borderCount, borderFrame, borderMode, borderMoved, borderPixels, borderPlace, borderRgba, borderRoom, borderShape, convertBordered,
  type BorderAsk, type BorderMove, type BorderOptions, type BorderPicture, type BorderResult,
} from './c64/picture-border';
export { BORDERED, borderOpen, borderPlan, borderZones, WHOLE_TOP, wholeZone, zoneHigh, zoneSprite, type BorderLayers, type BorderShape, type BorderStrip, type BorderZone } from './c64/border-plan';
export { borderProgram, borderSource } from './asm-border';
export { charProgram, charSource, matCanShow, matProgram, matSource } from './asm-converted';
export { GFX_PIC_EXT, gfxPicByRow, gfxPicBytes, gfxPicColors, gfxPicData, gfxPicKind, gfxPicMc, gfxPicNames, gfxPicOwn, gfxPicRuns, isGfxPic, readGfxPic, writeGfxPic, type GfxPic, type GfxPicParts } from './gfx-pic';
export type { ShowOptions } from './asm-show';
export { decodePicture, isPcPicture, PC_PICTURE_BROWSER, PC_PICTURE_EXT, PC_PICTURE_OWN, PC_PICTURE_SIDE } from './c64/picture-decode';
export { asmC64Notes, type AsmC64Note, type AsmInCart } from './asm-c64check';
export { ASM_BLOCK_INFO, ASM_BLOCK_KINDS, ASM_COLOURS_ROW_MAX, ASM_CURVE_SHAPES, ASM_DATA_AS, ASM_MARK_CHOICES, ASM_MARK_WORDS, ASM_TEXT_ENDS, ASM_TYPE_CHOICES, asmApplyLineEdits, asmBlockBytes, asmBlockCount, asmBlockCountEdits, type AsmBlockCount, asmBlockMarks, asmBlockText, asmColoursEdits, asmCurve, asmCurveText, asmEncodingAt, asmLabel, asmMarkAt, asmMarkMcEdit, asmNumber, asmSequence, asmTextBytes, asmTextProblem, asmTypeChoiceOf, asmTypeEdits, asmTypeTarget, asmTypedTexts, asmValues, assemblerSources, libraryLabel, type AsmDataAs, type AsmLineEdit, type AsmTextEnd, type AsmTypeTarget, type AssemblerSources, type AsmBlockInfo, type AsmBlockKind, type AsmBlockMark, type AsmBlockRequest, type AsmBlockText, type AsmCurve, type AsmCurveShape, type AsmTypeChoice } from './asm-blocks';
export { RELEASE_KINDS, releaseImage, releaseStarts, type ReleaseKind } from './asm-release';
export { asmSnapshotStart, buildHash, snapshotPicture, type AsmSnapshotStart } from './asm-snapshot';
export { AsmC64, CART_KEYS_TRIED, asmC64Text, c64Held, c64Key, C64_KEYS, C64Pace, c64Speed, c64SpeedText, C64_SPEEDS, C64_TURBO, FRAME_CYCLES, LINE_CYCLES, PAL_CLOCK, PAL_LINES, NOWHERE, keptMarks, type KeptFrame, type AsmC64Cart, type CartWay, type AsmC64DiskLoad, type AsmC64Load, type DriveHit, type AsmC64Options, type AsmC64TapeLoad, type AsmC64Program, type C64Key, type C64Snapshot } from './asm-c64';
export { RunTrace, TRACE_SIZE, type TraceEntry } from './run-trace';
export { CHEAT_IN, CHEAT_OP, CHEAT_TESTS, CheatSearch, CheatWrites, cheatBasic, cheatCode, cheatFollowsRam, cheatFreezes, cheatHitBytes, cheatHitHi, cheatHitLo, cheatHitNumber, cheatHitPokes, cheatHitValue, cheatKeep, cheatKeep16, cheatName, cheatOffers, cheatRegDead, cheatRelText, cheatRevert, cheatRuns, cheatsApply, cheatScan, cheatStartValue, cheatState, cheatsText, cheatTestOf, cheatTestText, cheatWriters,
  type CheatCollision, type CheatCounter, type CheatHit, type CheatInit, type CheatKept, type CheatOffer, type CheatScan, type CheatState, type CheatStep, type CheatSure, type CheatTest, type CheatTestHow, type CheatWriteKind, type CheatWriter, type CheatWriteSeen } from './cheats';
export { compileCond, condStops, condText, readyConds, tidyCond, type BreakCond, type CondContext, type CondFn, type ReadyCond } from './break-cond';
export { ASM_BREAK_FILE_MAX, ASM_BREAK_MAX, ASM_WATCH_AT_MAX, ASM_WATCH_LEN_MAX, ASM_WATCH_MAX, asmPlace, asmWatchRows, asmWatchText, asmWatchedStops, parseAsmWatch, tidyAsmBreakpoints, asmDebugNames, tidyAsmScreenStops, tidyAsmWatchpoints, type AsmWatchRow } from './asm-breaks';
export { BREAK_NAME_MAX, accessKey, breakKey, breakMatches, breakRows, breakSpan, driveKey, liveBreaks, screenWatched, tidyBreakInfo, tidyBreakName, watchedStops, watchpoints, withBreakInfo, type BreakInfo, type BreakKind, type BreakRow } from './break-list';
export { RASTER_REGS, RASTER_REG_TEXT, RASTER_LINES, RASTER_CYCLE, SCREEN_DOC_BG_NAMES, rasterSplits, screenDocRaster, screenDocColourAt, type RasterSplit, type RasterWrite, type ScreenDocRaster } from './screen-doc';
export { SCREEN_DOC_CELLS, SCREEN_DOC_COLS, SCREEN_DOC_ROWS, SCREEN_DOC_MODES, SCREEN_DOC_MODE_TEXT, SCREEN_DOC_COLOR_NAMES, ScreenDocEdit, asmConstEdit, asmScreenAt, asmScreenBlocks, copyScreenDoc, machineScreen, machineScreenWrite, screenDoc, screenDocBox, screenDocBytes, screenDocCell, screenDocChanges, screenDocChars, screenDocClip, screenDocClipColoured, screenDocFlood, screenDocFromBytes, screenDocLine, screenDocOf, screenDocPaste, screenDocPixels, screenDocRect, screenDocSource, screenDocTyped, type AsmScreen, type AsmScreenBlock, type MachineScreen, type ScreenDoc, type ScreenDocCell, type ScreenDocClip, type ScreenDocMode, type ScreenDocRect, type ScreenDocWrite, type ScreenMachine } from './screen-doc';
export { SCREEN_ONS, SCREEN_SQUARE, SCREEN_STOPS_MAX, ScreenWatch, screenCell, screenHitText, screenKey, screenOnSentence, screenOnText, screenSourceText, screenSquareAt, screenSquareText, tidyScreenStops, toggleScreenStop, type ScreenHit, type ScreenOn, type ScreenSeen, type ScreenSource, type ScreenSourceKind, type ScreenWrite } from './screen-watch';
export { RunBack, type BackCounts, type BackEnd, type BackFrame, type BackStops, type FilmMarks } from './run-back';
export { WATCH_ONS, keepWatchSeen, newWatchState, tidyWatch, watchAfter, watchBefore, watchByteText, watchBytesText, watchCond, watchCondError, watchNext, watchOnSentence, watchOnText, watchSet, watchStopsAfter, type WatchHit, type WatchOn, type WatchSeen, type WatchSet, type WatchState, type WatchWrite } from './watchpoints';
export { readOceanDisk, type OceanDisk, type OceanDiskFile } from './c64/ocean-disk';
export { attachCart, attachedCartFor, type AttachedCart } from './attach-cart';
export { reasmC64, reasmCallSite, reasmDebugProgram, reasmMachine, reasmTapeLoad, reasmDiskLoad, reasmStartText, startsAsItLoads, type ReasmDebugProgram, type ReasmDebugProject, type ReasmStart } from './reasm-debug';
export { asListed, copiedFrom, listedAt, liveLines, LIVE_CODE, LIVE_DATA, LIVE_DATA_ROW, type LiveLine, type LiveListed } from './reasm-debug';
export { liveBytes, liveListing, liveRangeText, liveSource, type LiveSourceOptions } from './live-source';
export { ACCESS_READ, ACCESS_WRITE, accessMask, accessOf, accessStops, nextAccess, reasmRunFindings, toggleAccessStop, entersWritten, writtenAround, reasmProfile, profileAddrOf, profileLineOf, PROFILE_LISTING, type RunFinding } from './reasm-debug';
export { RASTER_FRAMES, RasterLog, rasterEndLine, rasterSourceText, rasterSummary, type RasterKind, type RasterRoutine, type RasterSource, type RasterSpan, type RasterSummary } from './asm-raster';
export { asmProfile, Profile, profileShare, profileWhereOf, type ProfiledProgram, type ProfileLine, type ProfileRoutine, type ProfileSummary, type ProfileWhere } from './asm-profile';
export { ASM_TEST_LIMIT, asmRoutineAt, asmTestLines, asmTests, runAsmTest, runAsmTests, type AsmTest, type AsmTestFail, type AsmTestItem, type AsmTestMachine, type AsmTestResult, type AsmTestTarget } from './asm-tests';
export { asmZeroPage, ZERO_PAGE, ZP_OWNER_TEXT, type ZpByte, type ZpMap, type ZpOwner, type ZpUse, type ZpUseLine } from './asm-zp';
export { asmLint, type AsmLint, type AsmLintKind, type AsmLintOptions } from './asm-lint';
export { asmSuggest, type AsmSuggestion } from './asm-suggest';
export { asmColumns, asmFormat, asmFormatRules, asmFormatText, asmLineStatement, asmLoopStep, DEFAULT_ASM_FORMAT, type AsmFormatChange, type AsmFormatRules, type AsmFormatted, type AsmLineStatement } from './asm-format';
export { asmLoopAt, asmLoopClosedAt, asmLoopLeft, type AsmLoop } from './asm-loop';
export { asmFlowProgram } from './asm-flow-program';
export { asmLoopMoves, asmLoopRead, asmLoopSpans, type AsmLoopRead, type AsmLoopSpan } from './asm-loop-moves';
export { asmFlow, asmFlowPlaces, asmInLoop, type AsmFlow, type AsmFlowBlock, type AsmFlowLabel, type AsmFlowLoop, type AsmFlowProgram, type AsmJump } from './asm-flow';
export { COMMENT_DATE_FORMATS, COMMENT_FIELD_KINDS, COMMENT_LIMITS, COMMENT_TEMPLATES, commentBlockText, commentDate, commentFieldValue, commentLabelAt, commentPrefs, commentTemplate, commentTemplateOwn, commentTitleValue, type CommentBlock, type CommentContext, type CommentDateFormat, type CommentField, type CommentFieldKind, type CommentInput, type CommentPrefs, type CommentRule, type CommentTemplate } from './comment-blocks';
export { ASM_TEMPLATES, asmStartCall, asmTemplateFile, asmTemplateSid, asmTemplateText, type AsmTemplate, type AsmTemplateFile, type AsmTemplateId, type AsmTemplateNaming, type AsmTemplateSetting, type AsmTemplateInput } from './asm-templates';
export { isPictureFile, PICTURE_FILE_EXT, PICTURE_TEMPLATES, pictureFileFormat, pictureFileMode, pictureFilesOf, readPictureFile } from './asm-picture-templates';
export { kickToTass, type Converted } from './code-convert';
export { patchIn64tass, scriptIn64tass, type Moved } from './script-convert';
export { padStoreAt, padStoreLine, padStoreReach, type PadStore, type PadStoreFind } from './script-padstore';
export { callScript, cryptScript, cryptStepsText, cryptWhereText, findCryptLoops, type CallScript, type CryptLoop, type CryptScript, type CryptStep } from './script-suggest';
export { runScriptInC64, SCRIPT_C64_CYCLES, type ScriptC64 } from './script-machine';
export { MARK_NAMES, planScriptActions, scriptActions, scriptDirectives, type ActionsPlan, type ScriptAction, type ScriptDirective } from './script-actions';
export { applyActionsPlan, applyScriptPlan, MCP_FILE_INSTRUCTIONS, MCP_FILE_TOOLS, MCP_INSTRUCTIONS, MCP_LIMITS, MCP_TOOLS, mcpAnnotateAnswer, mcpAnnotatePlan, mcpCallText, mcpNames, mcpNotDone, mcpRead, mcpTool, type McpAnnotatePlan, type McpAnswer, type McpContext, type McpTool } from './mcp';
export type { McpNames } from './mcp-base';
export { MCP_BLOCK_GIVES, MCP_BLOCK_LIMITS, MCP_BLOCK_TOOLS, mcpBlockAnswer, mcpBlockAsk, mcpBlockCallText, mcpBlockFind, mcpBlockJob, mcpBlockPlan, mcpScriptBlocks, type McpBlockAsk, type McpBlockJob, type McpBlockPlan, type McpBlockScript, type McpBlocksCtx } from './mcp-blocks';
export { trkInstrumentForm, trkInstrumentOf, trkInstrumentText, trkNo, trkNoteOf, trkNotesText, trkRowsOf, trkToken, trkWaveOf, trkWaveText, type TrkInstrumentForm } from './mcp-tracker-form';
export { MCP_TRACKER_EXPORT, MCP_TRACKER_FILE, MCP_TRACKER_LIMITS, MCP_TRACKER_PLAY, MCP_TRACKER_TOOLS, mcpHeardInstrument, mcpHeardScene, mcpHeardSong, mcpTrackerAnswer, mcpTrackerCallText, mcpTrackerNot, mcpTrackerPlan, mcpTrackerSong, mcpTrackerSound, mcpTrackerSounds, mcpTrackerWrong, type McpTrackerExport, type McpTrackerFile, type McpTrackerOutcome, type McpTrackerPlan, type McpTrackerPlay, type McpTrackerSound, type McpTrackerState } from './mcp-tracker';
export { MCP_PAINT_LIMITS, pntArea, pntColour, pntFrames, pntFrameWord, pntLayerNo } from './mcp-paint-form';
export { MCP_PAINT_EXPORT, MCP_PAINT_FILE, MCP_PAINT_PLAY, MCP_PAINT_STEPS, MCP_PAINT_TOOLS, mcpPaintAnswer, mcpPaintCallText, mcpPaintDraw, mcpPaintEdit, mcpPaintKit, mcpPaintLook, mcpPaintNot, mcpPaintOrder, mcpPaintPicture, mcpPaintShow, mcpPaintWhere, mcpPaintWrong, type McpPaintEnv, type McpPaintNow, type McpPaintOrder, type McpPaintOut, type McpPaintOutcome, type McpPaintPlan, type McpPaintShow, type McpPaintState } from './mcp-paint';
export { MCP_LIBRARY_KINDS, MCP_LIBRARY_LIMITS, MCP_LIBRARY_TOOLS, mcpLibraryAnswer, mcpLibraryAsk, mcpLibraryNot, type McpLibraryAdd, type McpLibraryAsk, type McpLibraryPlan, type McpLibraryRange, type McpLibraryWant } from './mcp-library';
export { MCP_SCRIPT_LIMITS, MCP_SCRIPT_TOOLS, mcpScriptAnswer, mcpScriptAsk, mcpScriptChanges, mcpScriptCount, mcpScriptNot, mcpScriptNotRun, mcpScriptOf, mcpScriptPlan, type McpScriptAsk, type McpScriptPlan } from './mcp-script';
export { MCP_LIVE_TOOLS, MCP_READ_ONLY, mcpAsmCheck, mcpAsmRead, mcpAsmWriteAnswer, mcpAsmWritePlan, mcpBreakpointsOf, mcpBuildAnswer, mcpDebugAnswer, mcpDebugPlan, mcpDebuggerText, mcpScreen, mcpWriteCheck, mcpWriteLine, type McpAsmWritePlan, type McpBreakpoint, type McpBuildResult, type McpDebugCtx, type McpDebugInfo, type McpDebugPlan, type McpHeard } from './mcp-live';
export { commandProgram, MCP_CLIENT_IDS, MCP_CLIENTS, MCP_ENV, mcpClientFile, mcpClientId, mcpClientInfo, mcpClientLaunch, type McpClientInfo, type McpClientLaunch } from './mcp-clients';
export { JS_CALL_LIMIT, JS_RUN_LIMIT, PADS_LIVE_MS, runJs, type JsExtras, type ScriptEngine, type ScriptPadsNow } from './script-js';
export { GUI_APP_TABS, GUI_CANVAS, GUI_DRAW, GUI_ROWS, GUI_TEXT, GUI_TIMERS, GUI_WIDGETS, GUI_WINDOWS, guiApi, guiNumber, type GuiContext, type GuiDialogSpec, type GuiFieldSpec, type GuiFrameSpec, type GuiIn, type GuiMenuItemSpec, type GuiNodeSpec, type GuiOut, type GuiPointer, type GuiWindowSpec, type ScriptGuiHost } from './script-gui';
export { PYODIDE_FILES, PYODIDE_VERSION, PYTHON_VERSION, pythonGlobals, pythonLoaded, runPy, setPython, type PythonRuntime } from './script-py';
export { SINDRI_BUDGET, SINDRI_RUN_CYCLES, sindriApi, type SindriContext } from './script-sindri';
export { BROKKR_FORMATS, brokkrApi, type BrokkrContext } from './script-brokkr';
export { loaderApi, type ScriptLoaderData } from './script-loader';
export { blocksApi, scriptBlocksData, type ScriptBlock, type ScriptBlocksData } from './script-blocks';
export { decodeText, encodeText, fieldSize, fieldTypeText, readStruct, STRUCT_FIELDS, STRUCT_SIZE, STRUCT_TYPES, structFields, structSize, structText, validStruct } from './struct';
export { snapshotApi, snapshotRequestText, type ScriptSnapshotData, type ScriptSnapshotRequest } from './script-snapshot';
export { codeTitle, planScriptsRequests, scriptsApi, scriptsRequestText, SCRIPTS_CALL_DEPTH, SCRIPTS_REQUESTS, SCRIPTS_RUN_CHAIN, type ScriptInfo, type ScriptScriptsData, type ScriptScriptsRequest, type ScriptsPlan } from './script-scripts';
export { diskRequestText, disksApi, type ScriptDiskRequest, type ScriptDisksData } from './script-disks';
export { tapeRequestText, tapesApi, type ScriptTapeRequest, type ScriptTapesData } from './script-tapes';
export { debugApi, debugRequestText, DEBUG_BREAKS, DEBUG_COMMANDS, type ScriptDebugData, type ScriptDebugMarks, type ScriptDebugRequest } from './script-debug';
export { debugCommandText, debugLiveData, isSnapshotCommand, type ScriptDebugCommand, type ScriptDebugLive, type ScriptDebugPlace } from './script-debug-live';
export { SESSION_SNAPSHOTS, SNAPSHOT_NAME, snapshotInfo, snapshotName, type ScriptDebugSnap, type ScriptSnapInfo } from './script-debug-snap';
export { type ScriptDebugProgram } from './script-debug-c64';
export { coverRanges, profileRows, traceLine, traceRows, type ScriptProfile, type ScriptProfileLine, type ScriptProfileRoutine, type ScriptProfileSpot, type ScriptTraceRow } from './script-debug-tools';
export { assemblerApi, assemblerRequestText, ASSEMBLER_WRITES, ASSEMBLER_FILE_MAX, type ScriptAssemblerData, type ScriptAssemblerRequest } from './script-assembler';
export { cartridgeRequestText, cartridgesApi, CRT_STRUCTS, type ScriptCartridgeRequest, type ScriptCartridgesData } from './script-cartridges';
export { CBM80, CrtEdit, programCartridge, CRT_CHIP_MAX, CRT_IMAGE_MAX, type CrtEditChip, type ProgramCartridge } from './c64/crtedit';
export { CRT_LAYOUTS, crtLayout, crtLayoutName, type CrtLayout, type CrtLayoutChip } from './c64/crt-layouts';
export { LIBRARY_REQUESTS, libraryApi, libraryRequestText, type ScriptLibraryData, type ScriptLibraryRequest } from './script-library';
export { SID_REQUESTS, SID_RUN_DEFAULT, SID_RUN_FRAMES, sidApi, sidRequestText, type ScriptSidData, type ScriptSidRequest, type ScriptSidTune } from './script-sid';
export { BUILD_REQUESTS, buildApi, buildRequestText, type ScriptBuildData, type ScriptBuildRequest } from './script-build';
export { applyExportRequest, exportApi, exportFileName, exportRequestText, type ScriptExportData, type ScriptExportRequest } from './script-export';
export { C64_COLOR_NAMES, c64Color, C64_START_TEXT, resetScreen, SCREEN_C64, SCREEN_MAX, SCREEN_ROUTINES, SCREEN_RAM, COLOR_RAM, BORDER_AT, BACKGROUND_AT, screenApi, screenMemory, screenRanges, startScreenMemory, screenRoutine, screenSize, screenTraps, textPetscii, TextScreen, vicMatrix, c64TextScreen, type ScreenContext, type ScreenMemory, type ScreenSize, type ScriptScreen } from './script-screen';
export { BLOCK_BYTES, BLOCK_CODE_LINE, BLOCK_NUMBER_FUNCS, BLOCK_TYPE_WORDS, BLOCK_VALUES, BlockError, blockApi, blockBytes, blockChoiceOf, blockChoices, blockDefault, blockFromWritten, blockNumber, blockRead, blockTypeBase, blockTypeSize, blockTypeTakes, blockTypeText, blockValue, blockValueText, parseBlockType, parseBlockWritten, scriptBlockSpec, scriptOutColours, BLOCK_GFX, type BlockChoice, type BlockGfx, type BlockCode, type BlockNumber, type BlockPort, type BlockType, type BlockWritten, type ScriptBlockData, type ScriptBlockResult, type ScriptBlockSpec } from './script-block';
export { COLOR_NAMES, COLOR_LUMA, COLOR_DARKER, COLOR_LIGHTER, COLOR_RAMPS, COLOR_EFFECTS, COLOR_TABLE_DEFAULTS, COLOR_TABLE_MAX, COLOR_FRAMES_MAX_BYTES, COLORTABLE_SCRIPT, COLORTABLE_JS, COLORTABLE_PY, asmColorTableBlock, colorByte, colorTableColors, colorTableFrames, colorTableLabels, colortableFits, type ColorEffect, type ColorNibble, type ColorRamp, type ColorTable } from './color-tables';
export { BLOCK_LINES, WAVEFORM_SCRIPT, asmWaveformBlock, blockRunKey, scriptBlockSeries, waveformFits, asmScriptBlockAt, asmScriptBlocks, scriptBlockCopy, scriptBlockCopyLabels, scriptBlockCopyName, scriptBlockRemoval, type ScriptBlockRef, type ScriptBlockRemoval, asmWithin, type AsmWithin, blockWorld, scriptBlockFinish, scriptBlockEdited, scriptBlockMarks, scriptBlockTables, type ScriptBlockTable, scriptBlockHeadLines, scriptBlockJob, scriptBlockLabel, scriptBlockPrepare, scriptBlockRoom, scriptBlockRun, scriptBlockStates, scriptReadsRoom, blockChainSources, blockTakesFrom, blockChainTakes, blockChainFeeds, blockChainMulticolor, blockChainRetake, scriptBlockOutSpec, scriptBlockScripts, type BlockRoom, type BlockRunner, type BlockRunStep, type BlockStep, type BlockStepPrepared, type BlockTake, type AsmScriptStep, type ScriptBlockRan, type AsmScriptBlock, type BlockInputInfo, type BlockScript, type BlockWorld, type ScriptBlockJob, type ScriptBlockPlan, type ScriptBlockPrepared, type ScriptBlockState, type ScriptBlockStatus } from './asm-script-blocks';
export { SCRIPT_CATEGORIES, SCRIPT_CATEGORY_LABEL, scriptCategory, scriptSortCompare, type ScriptCategory, type ScriptDoes, type ScriptSort } from './script-category';
export { ASM_MADE_KINDS, ASM_MADE_OF, dataSource, isBlockGfx, madeOutType, madeScriptFits, madeSpecFits, madeSpecMoves, madeWords, type AsmDataKind, type AsmMadeKind } from './asm-made-kinds';
export { asmBlockSpan, asmFreePlaces, asmMemoryParts, asmMusicFit, asmMusicMove, asmMusicSource, C64_OWN_MEMORY, type AsmFreePlace, type AsmMemoryPart, type AsmMusicCall, type AsmMusicMove, type AsmMusicMoveJob, type AsmMusicSource } from './asm-music-move';
export { ASM_D018_MASK, ASM_GFX_RULE, ASM_UNDER_PORT, asmGfxRefusal, asmGfxRooms, asmUnder, asmVicCode, asmVicSetup, isAsmGfxKind, VIC_CHAR_ROM, type AsmGfxKind, type AsmGfxRefusal, type AsmGfxRoom, type AsmUnder, type AsmVicSetup, type AsmVicWith } from './asm-gfx-place';
export { asmInsertAt, asmInsertOpen, asmProgramReads, type AsmInsertAt, type AsmInsertAtJob } from './asm-insert-at';
export { asmPictureApart, asmPictureCode, asmPictureIn, asmPictureMove, asmPictureOf, asmPictureScreen, type AsmPicture, type AsmPictureMove } from './asm-gfx-picture';
export { asmGfxBlock, asmGfxMove, asmVicBanks, asmVicWrites, type AsmGfxBlock, type AsmGfxHand, type AsmGfxMove, type AsmGfxMoveJob, type AsmVicWrite } from './asm-gfx-move';
export { checkMovedSid, moveSid, sidMoveMap, sidMoveProblem, type SidMoveCheck, type SidMoveMap, type SidMoveOptions, type SidSpan } from './c64/sid-relocate';
export { asmBlockCopy, asmBlockCopyName, asmBlockLines, asmBlockRemoval, asmLoneMarks, type AsmBlockCopy, type AsmBlockLines, type AsmBlockRemoval } from './asm-block-edit';
export { asmDataGives, asmDataKeep, asmDataPut, asmDataShape, asmDataSwitch, asmDataWrap, dataScriptStarter, type AsmDataGives, type AsmDataKept, type AsmDataPut, type AsmDataSources, type AsmDataWrap } from './asm-data-scripts';
export { ASM_GFX_OF, asmGfxSeries, gfxScriptMoves, gfxSeriesInput, GFX_BEFORE, type AsmGfxStep, asmGfxSwitch, asmGfxWrap, asmScriptBlockUnwrap, gfxOutputs, gfxScriptFits, gfxScriptGives, gfxSourceInput, gfxSourceValue, gfxScriptStarter, scriptBlockHeadEdits, type AsmGfxWrap, type GfxScriptGives } from './asm-gfx-scripts';
export { paramValueOk, parseParamTable, runResults, scriptParams, setScriptParams, startParamTable, type ParamTable, type ScriptParam } from './script-params';
export { isScriptFileName, readScriptFile, SCRIPT_FILE_MAX, SCRIPT_FOLDER, scriptFileName, scriptFileText, scriptFits, type StoredScript } from './script-file';
export { CODE_LIB_DESCRIPTION_MAX, CODE_LIB_FILE_MAX, CODE_LIB_FOLDERS, CODE_LIB_KINDS, CODE_LIB_LETTERS, CODE_LIB_NAME_MAX, codeLibAllMacros, codeLibCall, codeLibCalled, codeLibDecor, codeLibDedent, codeLibExportText, codeLibFileName, codeLibFileText, codeLibGroups, codeLibHit, codeLibIsMacro, codeLibLetter, codeLibMacroAt, codeLibMacroEntries, codeLibMacros, codeLibMatches, codeLibNameOf, codeLibNeeds, codeLibOrder, codeLibPlain, codeLibProjectFile, codeLibPutSub, codeLibRenameMacro, codeLibRest, codeLibSignature, codeLibStem, codeLibSubItems, codeLibSubs, codeLibSubText, codeLibTake, codeLibTakeOutSub, codeLibWrap, definesMacro, guessAsmLang, isCodeLibFileName, macroName, readCodeLibFile, type CodeLibBuilt, type CodeLibBuiltMacro, type CodeLibEntry, type CodeLibWhy, type CodeLibItem, type CodeLibKind, type CodeLibLibMacro, type CodeLibMacro, type CodeLibMeta, type CodeLibSub } from './code-library';
export { loadScripts, runChangeText, SCRIPT_KEYS, withRunChanges } from './script-hooks';
export { FILE_PAD_MAX, filePad, fileResultText, fileRunPlan, fileRunResults, padWithFile, type FileRunPlan, type ScriptFile, type ScriptFileResult } from './script-files';
export { scriptWatches, userWatches, watchByte, watchEntryKey, watchSpace, watchView, type WatchRow, type WatchSpace, type WatchSpot, type WatchView } from './script-watch';
export { BLOCK_PAD_FORM, blockEndNames, blockPad, type BlockPad, byteLines, checkScript, endedWell, runChanges, scriptStopAt, disassembleBytes, freePlace, initEmpty, withAddressNames, padData, padDiff, padNow, padStart, padText, type PadDataError, type PadDiff, SCRIPT_FLAGS, SCRIPT_P, tidyInit, linkName, loadedMask, maskRanges, type MusicField, musicNames, newScript, padName, scriptPlace, ScriptMachine, scriptStartMemory, type ScriptMemory, type StackEntry, rangeText, runScript, SCRIPT_LIMIT, scriptEndText, scriptEnv, scriptName, scriptNames, scriptPatches, withoutScriptPatches, writeScriptRun, type PadInstruction, type ScriptChange, type ScriptCheck, type ScriptEnd, type ScriptEnv, type ScriptLink, type ScriptProblem, type ScriptRange, type ScriptRun, type ScriptWriteFailure } from './script';
export { applyPatch, assemblePatch, programNames, patchAt, patchLang, patchEnd, patchesOn, patchFileName, patchPrg, patchSource, planPatch, projectUnpatched, revertPatch, straightCycles, switchPatch, unpatchedFiles, withPatch, withoutPatch, type PatchCode, type PatchError, type PatchLine, type PatchPlan, type PatchRequest, type PatchTime } from './patch';
export { NOTES_FILE, NOTES_TEXT_FILE, notesDocument, notesExport, notesFile, notesFor, notesText, lineHtml } from './notes-doc';
export { detectPacking, packerSignature, type PackingInfo } from './packing';
export { conclusive, depackers, depackerText, ioSummary, notPacked, packedData, packerNames, unpackedName, unpackLog, unpackPrg, unpackSummary, type LayerReport, type Roms, type UnpackDiskBoot, type UnpackRun, type UnpackTape } from './sindri';
export { driveCode, driveSymbol, runAddress, type DriveCode, type DriveCheck, type DriveSegment } from './drivecode';
export { addDecisionChecks, addRunChecks, checkDecisions, checkRun, type DecisionCheck, type RunCheck } from './runcheck';
export { addRunSeed, dropRunSeed, ownRun, packRunSeed, runSeedText, seedFromCover, seedFromFileUse, stretchBytes, unpackRunSeed, unseenUse, type RunSeedPart } from './runseed';
export { brokkrArgs, brokkrCommands, brokkrCommandText, brokkrPlan, crunchHere, NO_ROOM, packDecruncher, packNeeds, packWithBrokkr, type BrokkrCrunch, type BrokkrPack, type BrokkrPlan, type PackedFile, type PackTried } from './brokkr';
export {
  checkDecrunched, DEFAULT_PACK, editRanges, extraProblem, keepText, MEMORY_PLACES, mergeRanges, nothingPacked, placeSpan, ZP_PLACES, type PackPlace, packArgs, packEffective, packFileName, packImage, packInputs, packOptions, packOutName, packParts, packProblem, parseKeep,
  parseExomizer, rangeCover, shellWord, type ExomizerArea, type ExomizerReport, type PackCheck, type PackFile, type PackPart,
} from './pack';
export { C64_PACKED, C64_UNPACKED, PRG_MAX, c64NameWith, c64PackedName, c64UnpackedName, fileOwnName, filePackedName, filePackPrefs, filePackStart, filePackText, filesPackImage, filesPackLook, filesPackPrefs, filesPackStart, filesPackText, fileUnpackedName, fileUnpackText, type FilePackChoice, type FilesImage, type FilesLook, type FilesLookProgram } from './filepack';
export { splitArgs } from './util/args';
export { safeStem, sourceStem } from './util/names';
export { fileOffsetBases, offsetText } from './offsets';
export { addPlaylist, addPlaylistTunes, LIBRARY_PLAYLISTS, movePlaylistTune, newPlaylistName, PLAYLIST_NAME_MAX, PLAYLIST_TUNES_MAX, PLAYLISTS_MAX, playlistName, playlistOf, playlistsFileChanged, playlistsFileRemoved, playlistsJson, playlistsNow, readPlaylists, removePlaylist, removePlaylistTune, renamePlaylist, type LibraryPlaylist, type PlaylistTune } from './library';
export { charsetFile, fileStem, isLibraryFileName, isLibraryFolderName, isLibraryTracker, LIBRARY_INS_FOLDERS, LIBRARY_SONG_MAX_BYTES, LIBRARY_UNSORTED, libraryFolderName, libraryFolderOf, libraryFolderOrder, libraryPlace, trackerFileNamed, LIBRARY_EXT, libraryExt, LIBRARY_FOLDERS, LIBRARY_INDEX, LIBRARY_KINDS, LIBRARY_MAX_BYTES, LIBRARY_SNAPSHOT_MAX_BYTES, libraryMaxBytes, LIBRARY_READS, libraryHash, libraryItemHash, libraryIndexJson, libraryItems, libraryRange, librarySourceText, libraryStem, readLibraryFile, readLibraryIndex, safeFileName, sidWithTexts, spriteFile, tidyLibraryMedia, tidyLibraryTable, LIBRARY_ROW_MAX, uniqueLibraryName, type LibraryMedia, type LibraryColors, type LibraryDigi, type LibraryEntry, type LibraryFile, type LibraryItem, type LibraryKind, type LibrarySource } from './library';
export { LIBRARY_IMPORT_EXT, libraryImport, libraryImportKinds, type LibraryImport } from './library-import';
export { isLibraryTable, libraryColourRows, libraryTableBlock, libraryTableText, libraryTableValues, lohiWords, looksLikeColours, type LibraryTable, type LibraryTableKind } from './library-tables';
export * from './tracker';
export * from './paint';
export { knownRoutines, learnable, learnProject, learnRoutine, readRoutineLibrary, ROUTINE_MAX, ROUTINE_MIN, routineAt, routineSuggestions, sameRoutine, startsRoutine, type KnownRoutine, type Routine, type RoutineMatch } from './routines';
export { DISK_KINDS, DiskEdit, diskKindOf, diskName, type DiskEntry, type DiskFileType, type DiskKind } from './c64/diskedit';
export { isLnx, lnxFileBytes, makeLnx, readLnx, type LnxArchive, type LnxFile, type LnxType } from './c64/lnx';
export { isPc64, makePc64, pc64Name, pc64TypeOf, readPc64, PC64_HEADER, type Pc64Type } from './c64/pc64';
export {
  c64FileOfHost, CONTAINER_KINDS, containerAdd, containerCopies, containerFormatDir, containerMakeDir, containerMakePartition, containerKindOf, containerKindOfName, containerList, containerNew, containerRead, containerRemove,
  containerRename, containerSame, containerTake, COPY_SUFFIX, hostCopyName, hostFileBytes, hostFileName, openDisk, sameC64File,
  type C64Dir, type C64File, type C64FileType, type ContainerChange, type ContainerItem, type ContainerKind, type ContainerList, type NewContainerKind,
} from './c64/container';
export { DIR_ART_LINES, DIR_TYPES, dirArtBytes, dirArtCode, dirArtDrawn, dirArtEnd, dirArtIsLine, dirArtKept, dirArtLine, dirArtLines, dirArtLost, dirArtNameCodes, dirArtRow, dirArtScreen, dirArtSpaced, dirArtText, dirArtTwin, type DirArtRow } from './c64/dirart';
export {
  ULTIMATE_AUDIO_PORT, ULTIMATE_AUDIO_RATE, ULTIMATE_AUDIO_SAMPLES, ULTIMATE_VIDEO_LINES, ULTIMATE_VIDEO_PORT, ULTIMATE_VIDEO_WIDTH, UltimateFrames, UltimateSound,
  ultimateAudioOf, ultimateAudioPacket, ultimateAudioRate, ultimateFrameRgba, ultimatePalette, ultimateVideoPacket,
} from './ultimate-stream';
export {
  ULTIMATE_JOY_INPUTS, ULTIMATE_JOY_KEYS, ULTIMATE_JOY_NAMES, ULTIMATE_KEYS, ULTIMATE_KEY_NAMES, ultimateInputOf, ultimateJoyEvents, ultimateKeyCode,
  ultimateKeyEvents, ultimateKeyName, ultimateKeysHeld, type UltimateInputEvent, type UltimateInputState, type UltimateTransition,
} from './ultimate-input';
export type { UltimateFrame } from './ultimate-stream';
export { CURSOR_OFF, KEY_BUFFER, KEY_BUFFER_SIZE, KEY_COUNT, ULTIMATE_NO_READ, ultimateBase, ultimateDiskType, ultimateDriveName, ultimateDriveOff, ultimateDrivesOf, ultimateDriveText, ultimateDumpName, ultimateFileKind, ultimateFoundOf, ultimateHex, ultimateInfoOf, ultimateKeys, ultimateProgramStart, ultimateProduct, ultimateReadParts, ultimateTitle, type UltimateDiskType, type UltimateDrive, type UltimateFail, type UltimateFound, type UltimateInfo, type UltimateMachine, type UltimateMountMode, type UltimateStart } from './ultimate';
