import { describe, expect, it } from 'vitest';
import { FAVS_MAX, FAV_LABEL_MAX, cleanPlace, favAt, favLabel, favMove, favsOf, favToggle, favWhere, placePath, type FmFav } from '../src/lib/fmfavs';
import type { FmPlace } from '../shared/ipc';

const desk: FmPlace = { dev: 'pc', path: 'C:\\Users\\me\\Desktop' };
const games: FmPlace = { dev: 'ult', path: '/Usb0/games' };
// a 1581 sub-directory GAMES (track 76) in a disk image of the device
const sub: FmPlace = { dev: 'ult', path: '/Usb0/disks/big.d81', inside: true, sub: ['76:47414d4553a0a0a0a0a0a0a0a0a0a0a0'] };

describe('the file manager\'s favourites', () => {
  it('reads what kr.files keeps: places with a name, each once, not more than the most', () => {
    expect(favsOf(null)).toEqual([]);
    expect(favsOf({ places: [] })).toEqual([]);
    expect(favsOf({ favs: 'no' })).toEqual([]);
    const kept = { favs: [
      { label: ' Desktop ', place: { ...desk, extra: 1 } },
      { label: 'again', place: { dev: 'pc', path: 'c:\\users\\ME\\desktop' } }, // the same place: left out
      { label: '', place: games }, // no name
      { label: 'Nowhere', place: { dev: 'ftp', path: '/' } }, // not a device
      { label: 'GAMES', place: sub },
      'not one',
    ] };
    expect(favsOf(kept)).toEqual([{ label: 'Desktop', place: desk }, { label: 'GAMES', place: sub }]);
    const many = { favs: Array.from({ length: FAVS_MAX + 5 }, (_, k) => ({ label: `f${k}`, place: { dev: 'pc', path: `C:\\f${k}` } })) };
    expect(favsOf(many)).toHaveLength(FAVS_MAX);
    expect(favsOf({ favs: [{ label: 'x'.repeat(200), place: desk }] })[0].label).toHaveLength(FAV_LABEL_MAX);
  });

  it('keeps of a place only what makes it one', () => {
    expect(cleanPlace({ dev: 'pc', path: 'C:\\', sub: ['1:00'] })).toEqual({ dev: 'pc', path: 'C:\\' });
    expect(cleanPlace(sub)).toEqual(sub);
    expect(cleanPlace({ dev: 'ult' })).toBeNull();
    expect(cleanPlace('C:\\')).toBeNull();
  });

  it('names a new favourite by its place, and by the folder it is in when the name is taken', () => {
    expect(favLabel(['This PC', 'C:', 'Users', 'me', 'Desktop'], [])).toBe('Desktop');
    expect(favLabel(['This PC', 'D:', 'old', 'Desktop'], [{ label: 'desktop', place: desk }])).toBe('old › Desktop');
    expect(favLabel([], [])).toBe('Folder');
  });

  it('adds a place last and takes it out the next time; says when there are the most', () => {
    const one = favToggle([], desk, ['This PC', 'C:', 'Users', 'me', 'Desktop']);
    expect(one).not.toBe('full');
    if (one === 'full') return;
    expect(one.added).toEqual({ label: 'Desktop', place: desk });
    const two = favToggle(one.favs, games, ['C64 Ultimate', 'Usb0', 'games']);
    if (two === 'full') throw new Error('full');
    expect(two.favs.map(f => f.label)).toEqual(['Desktop', 'games']);
    expect(favAt(two.favs, { dev: 'pc', path: 'c:\\users\\me\\desktop' })).toBe(0);
    // the same place again: taken out
    const out = favToggle(two.favs, { ...desk, path: desk.path.toUpperCase() }, []);
    if (out === 'full') throw new Error('full');
    expect(out.added).toBeNull();
    expect(out.favs.map(f => f.label)).toEqual(['games']);
    const full: FmFav[] = Array.from({ length: FAVS_MAX }, (_, k) => ({ label: `f${k}`, place: { dev: 'pc', path: `C:\\f${k}` } }));
    expect(favToggle(full, desk, ['Desktop'])).toBe('full');
    // a favourite there is taken out also when there are the most
    expect(favToggle(full, full[3].place, [])).not.toBe('full');
  });

  it('moves a favourite up and down, not past the ends', () => {
    expect(favMove(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(favMove(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(favMove(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(favMove(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('says where a favourite is, a sub-directory by its name', () => {
    expect(favWhere({ label: 'Desktop', place: desk })).toBe('C:\\Users\\me\\Desktop');
    expect(favWhere({ label: 'PC', place: { dev: 'pc', path: '' } })).toBe('This PC');
    expect(favWhere({ label: 'games', place: games })).toBe('C64 Ultimate: /Usb0/games');
    expect(favWhere({ label: 'GAMES', place: sub })).toBe('C64 Ultimate: /Usb0/disks/big.d81 › GAMES');
  });

  it('gives the path Copy path puts on the clipboard: a folder\'s, the C64 Ultimate\'s, a disk image\'s own file; none for This PC', () => {
    expect(placePath(desk)).toBe('C:\\Users\\me\\Desktop');
    expect(placePath({ dev: 'pc', path: 'C:\\' })).toBe('C:\\');
    expect(placePath(games)).toBe('/Usb0/games');
    expect(placePath(sub)).toBe('/Usb0/disks/big.d81');
    expect(placePath({ dev: 'pc', path: 'D:\\disks\\tools.d64', inside: true })).toBe('D:\\disks\\tools.d64');
    expect(placePath({ dev: 'pc', path: '' })).toBe('');
  });
});
