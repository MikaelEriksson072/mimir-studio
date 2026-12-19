/* The tables a script block wrote, folded in the Assembler's editor (spec 10.7, *Tabellerna hopfällda*): Monaco's own
 * fold of the lines indented under a table's label is closed when Mimir writes the block, when a file is first shown in
 * an editor and when its text comes anew from outside the editor. Its arrow in the margin opens it as any fold, and the
 * editor's place in the file (its view state, kept per file) keeps it as it was left.
 *
 * Monaco's folding model is not in its API: it is reached through the editor's folding contribution, and a fold is closed
 * only where one starts at the table's label and ends in the table, so that no other lines are ever folded. A table of
 * colours (`@block table colours`) is not folded while the editor draws pictures: its picture stands for its lines. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { scriptBlockTables, type ScriptBlockTable } from '@mimir/core';

interface FoldRegion { readonly startLineNumber: number; readonly endLineNumber: number; readonly isCollapsed: boolean }
interface FoldModel { getRegionAtLine(line: number): FoldRegion | null; toggleCollapseState(regions: FoldRegion[]): void }
interface FoldController { getFoldingModel(): Promise<FoldModel | null> | null }

/** which tables to fold: all of them (`true`), or those with these labels */
export type TablePick = true | ReadonlySet<string>;

/** The script tables of the editor's file folded (those `pick` names), once Monaco has its folds for the text; a table
 *  with the caret in its lines is left open (Monaco would open it again), and with `pictures` (the editor draws them) a
 *  table of colours. Resolves to how many were folded. */
export async function foldScriptTables(e: Monaco.editor.ICodeEditor, pick: TablePick = true, pictures = false): Promise<number> {
  const m = e.getModel();
  if (!m || (pick !== true && !pick.size)) return 0;
  const c = e.getContribution('editor.contrib.folding') as unknown as FoldController | null;
  const fm = await c?.getFoldingModel?.();
  // (the editor shows another file by now)
  if (!fm || e.getModel() !== m || m.isDisposed()) return 0;
  const tables = scriptBlockTables(m.getValue()).filter(t => (pick === true || pick.has(t.label)) && !(pictures && t.colours));
  const sel = e.getSelections() ?? [];
  const inside = (t: ScriptBlockTable, end: number) => sel.some(s => [s.startLineNumber, s.endLineNumber].some(l => l > t.line && l <= end));
  const shut: FoldRegion[] = [];
  for (const t of tables) {
    const r = fm.getRegionAtLine(t.line);
    if (!r || r.isCollapsed || r.startLineNumber !== t.line || r.endLineNumber > t.end || inside(t, r.endLineNumber)) continue;
    shut.push(r);
  }
  if (shut.length) fm.toggleCollapseState(shut);
  return shut.length;
}

/** the labels of the tables in lines `from` to `to` of a text (those a block just written has) */
export const tablesIn = (text: string, from: number, to: number): Set<string> =>
  new Set(scriptBlockTables(text).filter(t => t.line >= from && t.line <= to).map(t => t.label));
