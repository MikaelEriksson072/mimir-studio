/* What the tests moved out of app.spec.ts share with it: a label of the demo and its new name, a tab of a script's
 * output, and rows of the listing by their address. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';
import { listing, type ListingRow } from './helpers';

export const OLD = 'var_092d';
export const NEW = 'sine_pos';
/** a tab of the output under a script's editor (Init, Watch, In the program, Scratchpads, Last run, Problems) shown */
export const outTab = async (page: Page, name: 'Settings' | 'Init' | 'Watch' | 'In the program' | 'Scratchpads' | 'Last run' | 'Problems') => {
  const tab = page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: new RegExp(`^${name}`) });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
};

export const rowAt = (rows: ListingRow[], adr: string) => rows.find(r => !r.hdr && r.adr === adr && r.text && !r.text.endsWith(':'));
export const headerAt = (rows: ListingRow[], adr: string) => rows.find(r => r.hdr && r.adr === adr);
export const userHeader = (page: Page, adr: string) => listing(page).locator('.row.hdr', { has: page.locator('.adr', { hasText: adr }) }).locator('.hdr-user');
