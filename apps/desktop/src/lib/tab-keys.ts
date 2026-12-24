/* The keys of a tab that has them wherever the focus is (SidTracker, spec 10.10, which is played by hand): the tab puts
 * what takes them here while it is shown, and the window's own key handler (App.tsx) asks it, so that the tab's code
 * need not be there from the start. */
import { create } from 'zustand';

export const tabKeys: { take: ((e: KeyboardEvent) => void) | null } = { take: null };

/** What sounds behind its tab, told by the tab in the same way: how to stop it (null: nothing plays), and how loud its
 *  voices are now, 0-255, read for each picture and not a state, as it changes sixty times a second. */
export const useTabSound = create<{ stop: (() => void) | null }>(() => ({ stop: null }));
export const tabLevels: { now: readonly number[] } = { now: [] };
