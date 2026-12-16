/* =====================================================================
 * The two at the foot of the Assembler's file list (spec 10.7 Skriptblocken i fillistan, 10.8 Längst ner i Assemblerns
 * fillista): Scripts in the code and Macros and code, the part of the list each takes while open. Apart from the ui
 * store, which needs the DOM, so that the tests read it in node.
 * ===================================================================== */

/** the part of the Assembler's file list the macro and code libraries take while open at its foot, at first */
export const CODE_LIB_PART = 0.6;
/** a part kept or dragged, within what leaves both the libraries and the files room (a fifth of the list at least) */
export function codeLibPartOf(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(0.85, Math.max(0.2, v)) : CODE_LIB_PART;
}

/** the part of the Assembler's file list the script blocks' list takes while open at its foot, at first */
export const SCRIPTS_PART = 0.3;
/** a part kept or dragged for the script blocks' list (an eighth of the list at least) */
export function scriptsPartOf(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(0.85, Math.max(0.12, v)) : SCRIPTS_PART;
}
/** the most of the file list the two at its foot take together, both open: the files keep a quarter (the folder's
 *  line and the list's head are in it) */
export const DOCK_ROOM = 0.75;
/** The parts the two at the list's foot take, those open: kept or dragged, one alone as it is; both open, made smaller
 *  alike when together they would take more than DOCK_ROOM of the list. */
export function dockParts(scripts: number | null, lib: number | null): { scripts: number; lib: number } {
  if (scripts == null || lib == null) return { scripts: scripts ?? 0, lib: lib ?? 0 };
  const k = scripts + lib > DOCK_ROOM ? DOCK_ROOM / (scripts + lib) : 1;
  return { scripts: scripts * k, lib: lib * k };
}
