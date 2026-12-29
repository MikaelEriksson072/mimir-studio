/* The menus at the left of SidTracker's bar (spec 10.10): File, and beside it Scene and Pattern, with all that is done to
 * the scene and to the pattern that are worked in, whichever of the three views is shown (lib/tracker-scenes.ts). They are a
 * row, as the title bar's menus are: with one of them open the pointer on another opens that one, and so do ← and →. */
import React, { useEffect, useRef, useState } from 'react';
import { trk } from '../../store/tracker';
import { addTrkToLibrary, askNewTrk, exportTrk, openTrk, openTrkDemo, openTrkOfProject, openTrkRecent, pickSid, saveTrk, saveTrkAs, showTrkInfo, trkDesktop, useTrkFiles } from '../../lib/tracker-files';
import { addSongToLibrary } from '../../lib/tracker-library';
import { useTrkProject } from '../../lib/tracker-project';
import { cellMenu, renamePattern, renameScene, sceneMenu, workedIn } from '../../lib/tracker-scenes';
import { patternNo, type PopAt } from '../../lib/tracker-typing';
import { trkUi } from '../../lib/tracker-ui';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { rectOf, TrkPop } from './TrkArrange';

/** what a menu of the row is to the window, which says which one is open */
const OWNER = 'tracker-';
/** the scene or the pattern whose name is typed, and where the button is it was asked from */
interface Naming { what: 'scene' | 'pattern'; i: number; at: PopAt }

/** `open`: the window's menu that is open, by what opened it */
export function TrkMenus({ open }: { open: string | null }) {
  const row = useRef<HTMLDivElement>(null), inProject = useTrkProject(s => !!s.dir), [naming, setNaming] = useState<Naming | null>(null);
  const menus: { name: string; title: string; items: (at: PopAt) => MenuItem[] }[] = [
    { name: 'File', title: inProject ? 'The song\'s file, and the project\'s other songs: new, open, save, take in a .sid, export' : 'The song\'s file: new, open, save, take in a .sid, export', items: fileMenu },
    { name: 'Scene', title: 'The scene you are in: a new one after it, duplicate, rename, its length, move, delete, and delete all scenes', items: at => { const { scene: i } = workedIn(); return sceneMenu(i, { rename: () => setNaming({ what: 'scene', i, at }) }); } },
    { name: 'Pattern', title: 'The pattern you are in: another one, a copy, rename, its length, transpose, clear, delete, and delete all patterns', items: at => { const { scene, ch } = workedIn(); return cellMenu(scene, ch, at, { rename: i => setNaming({ what: 'pattern', i, at }) }); } },
  ];
  const show = (k: number): void => {
    const at = rectOf(row.current!.children[k]);
    trkUi.menu(at.left, at.bottom + 4, menus[k].items(at), { owner: OWNER + menus[k].name, side: dir => show((k + dir + menus.length) % menus.length) });
  };
  return (
    <>
      <div className="trk-menus" ref={row}>
        {menus.map(({ name, title }, k) => {
          const on = open === OWNER + name;
          return (
            // (the press does not close the menu, so that it is known when the button is let go which one was open)
            <button key={name} className={cx('trk-chip', on && 'on', k === 0 && 'trk-file')} aria-haspopup="menu" aria-expanded={on} title={title}
              onMouseDown={e => e.stopPropagation()} onClick={() => (on ? trkUi.noMenu() : show(k))} onMouseEnter={() => { if (open?.startsWith(OWNER) && !on) show(k); }}>{name}<Icon name="down" size={11} /></button>
          );
        })}
      </div>
      {naming && <NameBox key={`${naming.what} ${naming.i}`} {...naming} onClose={() => setNaming(null)} />}
    </>
  );
}

function fileMenu(): MenuItem[] {
  const recent = useTrkFiles.getState().recent, { dir: project, songs, file } = useTrkProject.getState();
  return [
    { label: project ? 'New song…' : 'New song', icon: 'doc', run: () => void askNewTrk() },
    ...(project ? [{ label: 'Songs of the project', icon: 'folder', children: songs.map((x): MenuItem => ({ label: x.replace(/\.mtrk$/i, ''), checked: x === file, run: () => void openTrkOfProject(x) })) } as MenuItem] : []),
    { label: 'Open…', key: 'Ctrl+O', icon: 'folder', run: () => void openTrk() },
    ...(recent.length ? [{ label: 'Open recent', icon: 'clock', children: recent.map((x): MenuItem => ({ label: x.name, run: () => void openTrkRecent(x) })) } as MenuItem] : []),
    { label: 'Open the demo song', icon: 'music', run: () => void openTrkDemo() },
    { sep: true },
    { label: 'Save', key: 'Ctrl+S', icon: 'disk', run: () => void saveTrk() },
    { label: 'Save as…', key: 'Ctrl+Shift+S', run: () => void saveTrkAs() },
    ...(project && file ? [{ label: 'Rename the file…', run: () => useTrkFiles.setState({ dialog: 'name', naming: 'rename' }) } as MenuItem, { label: 'Delete this song…', icon: 'trash', run: () => useTrkFiles.setState({ dialog: 'remove' }) } as MenuItem] : []),
    ...(!project && trkUi.project ? [{ label: 'Create a project from this song…', icon: 'folder', run: trkUi.project } as MenuItem] : []),
    ...(trkDesktop() ? [{ label: 'Add to library', icon: 'library', run: () => void addSongToLibrary() } as MenuItem, { label: 'Add to library as a .sid', run: () => void addTrkToLibrary() } as MenuItem] : []),
    { sep: true },
    { label: 'Import a .sid…', icon: 'import', run: () => void pickSid() },
    { label: 'Export…', key: 'Ctrl+E', icon: 'upload', run: () => exportTrk() },
    { sep: true },
    { label: 'Song info…', icon: 'info', run: showTrkInfo },
  ];
}

/** The field a scene or a pattern gets another name in, under its menu, as Live has no place for one: Enter or a press
 *  beside it gives the name, Escape does not. */
function NameBox({ what, i, at, onClose }: Naming & { onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null), gone = useRef(false), scene = what === 'scene';
  // (not before the box is there: it gives the keys back to what had them then)
  useEffect(() => { field.current?.focus(); field.current?.select(); }, []);
  const done = () => { const text = field.current?.value ?? ''; onClose(); if (!gone.current) (scene ? renameScene : renamePattern)(i, text); };
  return (
    <TrkPop at={at} label={`Rename the ${what}`} className="trk-namebox" onClose={done} onKey={e => { if (e.key === 'Enter') { e.preventDefault(); done(); } }}>
      <label><span>{scene ? `Scene ${i + 1}` : `Pattern ${patternNo(i)}`}</span>
        <input ref={field} defaultValue={(scene ? trk().song.scenes : trk().song.patterns)[i]?.name} maxLength={40} spellCheck={false} aria-label={`The ${what}'s name`} title="Enter: this name. Escape: as it was"
          onKeyDown={e => { if (e.key === 'Escape') gone.current = true; }} onPointerUp={e => e.stopPropagation()} />
      </label>
    </TrkPop>
  );
}
