/* The file manager's favourites (spec 13.5u): places the user comes back to, in the Go to… list of both sides. A
 * favourite is a place as a side has it (a folder of this computer or of the C64 Ultimate, a disk image or a 1581
 * sub-directory in one) with a name; they are kept in kr.files beside the two sides' places. */
import type { FmPlace } from '../../shared/ipc';

export interface FmFav { label: string; place: FmPlace }

/** the most favourites kept */
export const FAVS_MAX = 40;
/** the longest name a favourite has */
export const FAV_LABEL_MAX = 60;

export const samePlace = (a: FmPlace, b: FmPlace): boolean =>
  a.dev === b.dev && !!a.inside === !!b.inside && a.path.toLowerCase() === b.path.toLowerCase() && (a.sub ?? []).join('/') === (b.sub ?? []).join('/');

/** a place as it is kept: its device, its path, inside and the sub-directories downwards; null: not a place */
export function cleanPlace(p: unknown): FmPlace | null {
  if (!p || typeof p !== 'object') return null;
  const q = p as Partial<FmPlace>;
  if ((q.dev !== 'pc' && q.dev !== 'ult') || typeof q.path !== 'string') return null;
  const sub = q.inside && Array.isArray(q.sub) && q.sub.length && q.sub.every(s => typeof s === 'string') ? q.sub : null;
  return { dev: q.dev, path: q.path, ...(q.inside ? { inside: true } : {}), ...(sub ? { sub: [...sub] } : {}) };
}

/** the favourites in what kr.files keeps (its `favs`): those that are places with a name, each place once */
export function favsOf(kept: unknown): FmFav[] {
  const list = kept && typeof kept === 'object' ? (kept as { favs?: unknown }).favs : null;
  if (!Array.isArray(list)) return [];
  const out: FmFav[] = [];
  for (const f of list) {
    const place = cleanPlace(f && typeof f === 'object' ? (f as FmFav).place : null);
    const label = f && typeof f === 'object' && typeof (f as FmFav).label === 'string' ? (f as FmFav).label.trim().slice(0, FAV_LABEL_MAX) : '';
    if (place && label && !out.some(o => samePlace(o.place, place)) && out.length < FAVS_MAX) out.push({ label, place });
  }
  return out;
}

/** the name a new favourite gets from the crumbs of its place (This PC › C: › Users › Desktop): its own name, and
 *  when another favourite has that name, the one of the folder it is in before it (old › Desktop) */
export function favLabel(crumbs: string[], favs: readonly FmFav[]): string {
  const own = crumbs[crumbs.length - 1]?.trim() || 'Folder';
  const taken = (s: string) => favs.some(f => f.label.toLowerCase() === s.toLowerCase());
  const label = taken(own) && crumbs.length > 1 ? `${crumbs[crumbs.length - 2]} › ${own}` : own;
  return label.slice(0, FAV_LABEL_MAX);
}

/** the favourite a place is, if it is one */
export const favAt = (favs: readonly FmFav[], place: FmPlace): number => favs.findIndex(f => samePlace(f.place, place));

/** the place taken out of the favourites when it is one, else added last with the name of its crumbs;
 *  'full': there are FAVS_MAX already */
export function favToggle(favs: readonly FmFav[], place: FmPlace, crumbs: string[]): { favs: FmFav[]; added: FmFav | null } | 'full' {
  const at = favAt(favs, place);
  if (at >= 0) return { favs: favs.filter((_, k) => k !== at), added: null };
  if (favs.length >= FAVS_MAX) return 'full';
  const fav: FmFav = { label: favLabel(crumbs, favs), place: cleanPlace(place)! };
  return { favs: [...favs, fav], added: fav };
}

/** favourite `k` moved one place up (-1) or down (1) */
export function favMove<T>(list: readonly T[], k: number, by: -1 | 1): T[] {
  const to = k + by;
  if (k < 0 || k >= list.length || to < 0 || to >= list.length) return [...list];
  const out = [...list];
  [out[k], out[to]] = [out[to], out[k]];
  return out;
}

/** a 1581 sub-directory's name from the place's `sub` (its first track, then its name's 16 bytes in hex) */
const subName = (s: string): string => {
  const hex = s.slice(s.indexOf(':') + 1), out: string[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const b = parseInt(hex.slice(i, i + 2), 16);
    if (b === 0xa0 || Number.isNaN(b)) break;
    out.push(b >= 0x20 && b < 0x60 ? String.fromCharCode(b) : b >= 0xc1 && b <= 0xda ? String.fromCharCode(b - 0x80) : '?');
  }
  return out.join('').trim() || '?';
};

/** where a favourite is, said in a line: the path on this computer or the C64 Ultimate, the sub-directories in it */
export function favWhere(f: FmFav): string {
  const path = f.place.dev === 'pc' && f.place.path === '' ? 'This PC' : f.place.path;
  return `${f.place.dev === 'ult' ? 'C64 Ultimate: ' : ''}${path}${(f.place.sub ?? []).map(s => ` › ${subName(s)}`).join('')}`;
}

/** the path Copy path puts on the clipboard (spec 13.5u, 13.5v): the folder's on this computer, a C64 Ultimate's as
 *  the Ultimate writes it, and for a place inside a disk image or a tape the image's own file (a path Windows has);
 *  '' for This PC, the list of drives, which has none */
export const placePath = (p: FmPlace): string => (p.dev === 'pc' && p.path === '' ? '' : p.path);
