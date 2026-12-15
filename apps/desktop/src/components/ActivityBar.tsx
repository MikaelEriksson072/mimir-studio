import { Icon, type IconName } from '../lib/icons';
import { cx } from '../lib/util';
import type { Activity } from '../store/ui';

const ITEMS: [Activity, IconName, string][] = [['explorer', 'files', 'Explorer'], ['blocks', 'blocks', 'Blocks'], ['symbols', 'tag', 'Symbols'], ['bookmarks', 'bookmark', 'Bookmarks (Ctrl+B)'], ['scripts', 'script', 'Scripts'], ['pack', 'pack', 'Pack (Brokkr or Exomizer)'], ['library', 'library', 'Library (SIDs, sprites, charsets)'], ['codelib', 'codelib', 'Macros and code (Ctrl+Shift+M)']];
/** what a view at work is doing, in its button's tip */
const BUSY: Partial<Record<Activity, string>> = { pack: 'packing', scripts: 'a script is running' };

export function ActivityBar({ activity, counts = {}, busy = {}, hide, labels, tabbed = {}, onActivity, onPalette }: {
  /** views the project has not (an Assembler project's, spec 10.7) */
  hide?: readonly Activity[];
  /** views named otherwise in this kind of project (the re-assembler's code library) */
  labels?: Partial<Record<Activity, string>>;
  /** the view the side panel shows; null: the side panel is collapsed */
  activity: Activity | null;
  /** a number shown on a view's button (the bookmarks, the scripts, the ranges to pack, what is in the library) */
  counts?: Partial<Record<Activity, number>>;
  /** views at work (Pack while it packs, Scripts while one runs): a spinner on the button instead of the number */
  busy?: Partial<Record<Activity, boolean>>;
  /** views shown in a tab of the main window instead of the side panel (the Library, as Settings → General → Library
   *  says): the button opens the tab and is lit while it is the tab shown (true) */
  tabbed?: Partial<Record<Activity, boolean>>;
  onActivity: (a: Activity) => void; onPalette: () => void;
}) {
  return (
    <nav className="activity" aria-label="Views">
      {ITEMS.filter(([k]) => !hide?.includes(k)).map(([k, ic, own]) => [k, ic, labels?.[k] ?? own] as const).map(([k, ic, l]) => {
        const inTab = k in tabbed, on = inTab ? !!tabbed[k] : activity === k;
        return (
          <button key={k} className={cx(on && 'on', busy[k] && 'busy')} title={busy[k] ? `${l}: ${BUSY[k] ?? 'working'}…` : inTab ? `${l}, in its tab` : on ? `${l}: a click collapses the side panel (Ctrl+Shift+B)` : l} aria-label={l.replace(/ \(.*\)$/, '')} aria-pressed={on} aria-busy={busy[k] || undefined} onClick={() => onActivity(k)}>
            <Icon name={ic} size={20} />{busy[k] ? <span className="act-busy spinner" aria-hidden /> : counts[k] ? <span className="act-count">{counts[k]}</span> : null}
          </button>
        );
      })}
      <span className="grow" />
      <button title="Command palette (Ctrl+Shift+P)" aria-label="Command palette" onClick={onPalette}><Icon name="prompt" size={20} /></button>
    </nav>
  );
}
