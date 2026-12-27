/* SidTracker (spec 10.10): what the app and the command line use of it. */
export * from './song';
export { NOT_TURNED, RESTART_FRAMES, TrkEngine, type TrkMode, type TrkPlace, type TrkSweep, type TrkTaken, type TrkTurned } from './engine';
export { songSound, TrkPlayer, wavFile, wavHead, type TrkSound } from './player';
export { trkPatch, trkPatched, type TrkPatch } from './patch';
export * from './edit';
export * from './heard';
export { trkGlideSpeed, trkNoteAt, TrkPitch, trkRegisterAt, trkSlideSpeeds } from './pitch';
export * from './listen';
export * from './roll';
export { trkSongFromTake, trkTakeResult, trkTakeRows, type TrkTakeOptions, type TrkTakeResult } from './take';
export { newSet, trkSetMoved, trkSetResult, type TrkHand, type TrkSet } from './set';
export { trkDemoSong } from './demo-song';
export { TRK_PRESET_GROUPS, TRK_PRESETS, trkPreset, trkPresetSamples, type TrkPreset, type TrkPresetGroup } from './presets';
export { TRK_INS_KINDS, trkInstrumentKind, trkNotesOf, type TrkInsKind } from './kinds';
export { trkImportSid, trkRecordSid, trkSidHeader, type TrkImportOptions, type TrkImportReport, type TrkRecording, type TrkRecordOptions } from './import-sid';
export { trkExport, trkPrgFile, trkSidFile, type TrkExport, type TrkExportKind, type TrkExportOptions, type TrkPlayTime } from './player-6510';
export { trkFromSid } from './decode-sid';
