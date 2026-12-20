import { Icon, type IconName } from '../lib/icons';
import { cx } from '../lib/util';
import type { Activity } from '../store/ui';

// (the scripts and the library are tabs of the tab row, not views here: 10.3, 10.6)
/** the side panel's views, each with its icon and name (the title bar's View menu lists them too) */
export const ACTIVITY_ITEMS: [Activity, IconName, string][] = [['explorer', 'files', 'Explorer'], ['blocks', 'blocks', 'Blocks'], ['symbols', 'tag', 'Symbols'], ['bookmarks', 'bookmark', 'Bookmarks (Ctrl+B)'], ['pack', 'pack', 'Pack (Brokkr or Exomizer)'], ['codelib', 'codelib', 'Macros and code (Ctrl+Shift+M)']];
/** what a view at work is doing, in its button's tip */
const BUSY: Partial<Record<Activity, string>> = { pack: 'packing' };

export function ActivityBar({ activity, counts = {}, busy = {}, hide, labels, onActivity, onPalette }: {
  /** views the project has not (an Assembler project's, spec 10.7) */
  hide?: readonly Activity[];
  /** views named otherwise in this kind of project (the re-assembler's code library) */
  labels?: Partial<Record<Activity, string>>;
  /** the view the side panel shows; null: the side panel is collapsed */
  activity: Activity | null;
  /** a number shown on a view's button (the bookmarks, the ranges to pack, the code library's) */
  counts?: Partial<Record<Activity, number>>;
  /** views at work (Pack while it packs): a spinner on the button instead of the number */
  busy?: Partial<Record<Activity, boolean>>;
  onActivity: (a: Activity) => void; onPalette: () => void;
}) {
  return (
    <nav className="activity" aria-label="Views">
      {ACTIVITY_ITEMS.filter(([k]) => !hide?.includes(k)).map(([k, ic, own]) => [k, ic, labels?.[k] ?? own] as const).map(([k, ic, l]) => {
        const on = activity === k;
        return (
          <button key={k} className={cx(on && 'on', busy[k] && 'busy')} title={busy[k] ? `${l}: ${BUSY[k] ?? 'working'}…` : on ? `${l}: a click collapses the side panel (Ctrl+Shift+B)` : l} aria-label={l.replace(/ \(.*\)$/, '')} aria-pressed={on} aria-busy={busy[k] || undefined} onClick={() => onActivity(k)}>
            <Icon name={ic} size={20} />{busy[k] ? <span className="act-busy spinner" aria-hidden /> : counts[k] ? <span className="act-count">{counts[k]}</span> : null}
          </button>
        );
      })}
      <span className="grow" />
      <button title="Command palette (Ctrl+Shift+P)" aria-label="Command palette" onClick={onPalette}><Icon name="prompt" size={20} /></button>
    </nav>
  );
}
