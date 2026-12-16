/* The pictures of docs/manual/07-export-build.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { goTo, maskPaths, statusBar, stubDialogs, tab, until, type Shot } from '../manual-shots';

const titlebar = (page: Page): Locator => page.locator('.titlebar');
const menu = (page: Page): Locator => page.getByRole('menu');
const item = (page: Page, name: RegExp): Locator => menu(page).getByRole('menuitem', { name }).or(menu(page).getByRole('menuitemcheckbox', { name }));
const build = (page: Page): Locator => page.locator('.build');
const templates = (page: Page): Locator => page.getByRole('dialog', { name: 'Build templates' });
const git = (page: Page): Locator => page.locator('.git');
const gitList = (page: Page, name: string): Locator => git(page).getByRole('region', { name, exact: true });

/** a command of the command palette run */
async function palette(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Control+Shift+P');
  const q = page.getByRole('textbox', { name: 'Command', exact: true });
  await q.fill(text);
  await page.waitForTimeout(300);
  await q.press('Enter');
}

export const SHOTS: Shot[] = [
  {
    name: 'export-build-menu',
    setup: async ({ page }) => {
      await titlebar(page).getByRole('button', { name: 'Build, verify and export' }).click();
      await menu(page).waitFor();
      await page.waitForTimeout(400);
    },
    area: page => [menu(page), titlebar(page).getByRole('button', { name: 'Build & Run', exact: true })],
    pad: 22,
    callouts: [
      page => titlebar(page).getByRole('button', { name: 'Build & Run', exact: true }),
      page => titlebar(page).getByRole('button', { name: 'Build, verify and export' }),
      { at: page => item(page, /^Mimir's C64/), place: 'left' },
      { at: page => item(page, /^VICE/), place: 'left' },
      { at: page => item(page, /^C64 Ultimate: build/), place: 'left' },
      { at: page => item(page, /^Verify the round-trip/), place: 'left' },
      { at: page => item(page, /^Export the /), place: 'left' },
      { at: page => item(page, /^Open the export in/), place: 'left' },
    ],
  },
  {
    name: 'export-build-output',
    // (the bottom panel made taller, and the side panel and the inspector folded in: the tab as big as it gets)
    storage: { 'kr.sizes': JSON.stringify({ side: 272, insp: 312, bottom: 600 }) },
    setup: async ({ page }) => {
      page.setDefaultTimeout(30_000);
      await page.keyboard.press('F7');
      await until(async () => /round-trip (verified|failed)/.test(await statusBar(page).textContent() ?? ''), 90_000);
      await page.getByRole('button', { name: 'Collapse side panel' }).click();
      await page.getByRole('button', { name: 'Fold in the inspector' }).click();
      await tab(page, 'Build output').click();
      await page.waitForTimeout(600);
      // (the temporary build folder in the log shown in a user's own Temp folder)
      await page.evaluate(tmp => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue?.includes(tmp)) n.nodeValue = n.nodeValue.split(tmp).join('C:\\Users\\you\\AppData\\Local\\Temp');
      }, tmpdir());
    },
    area: page => [page.getByRole('region', { name: 'Panels' }), statusBar(page)],
    pad: 0,
    callouts: [
      page => build(page).getByRole('button', { name: 'Verify round-trip' }),
      page => build(page).getByRole('button', { name: 'Build & run', exact: true }),
      page => build(page).locator('.cmd').first(),
      page => build(page).getByText(/^built-in verifier:/).locator('..'),
      page => build(page).locator('.build-log'),
      page => statusBar(page).getByText(/round-trip verified/),
    ],
  },
  {
    name: 'export-templates',
    setup: async ({ page }) => {
      page.setDefaultTimeout(30_000);
      await palette(page, 'New build template from the original');
      await templates(page).waitFor();
      await page.waitForTimeout(1200);
      await templates(page).locator('.tpl-help summary').click();
      await page.waitForTimeout(400);
    },
    area: page => templates(page),
    callouts: [
      page => templates(page).getByText('Mimir’s', { exact: true }),
      page => templates(page).getByText('Yours', { exact: true }),
      page => templates(page).getByRole('button', { name: 'New template' }),
      page => templates(page).getByRole('tablist', { name: 'Script' }),
      page => templates(page).getByRole('group', { name: 'Show' }),
      { at: page => templates(page).locator('.tpl-editor .view-line', { hasText: '{source}' }), place: 'right' },
      page => templates(page).locator('.tpl-help summary'),
      page => templates(page).getByRole('button', { name: 'Use in this project' }),
    ],
  },
  {
    name: 'export-git',
    // (the bottom panel closed, and the side panel once the demo is loaded: the Git tab as tall and wide as it gets)
    storage: { 'kr.bottomPanel': 'false' },
    setup: async ctx => {
      const { app, page, profile, work } = ctx;
      page.setDefaultTimeout(30_000);
      await page.getByRole('button', { name: 'Collapse side panel' }).click();
      // (git with a configuration of the picture's own, not the user's: the author of the commits is "You")
      const config = join(profile, 'gitconfig');
      writeFileSync(config, '[user]\n\tname = You\n\temail = you@example.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n');
      await app.evaluate((_e, c) => { process.env.GIT_CONFIG_GLOBAL = c; process.env.GIT_CONFIG_NOSYSTEM = '1'; }, config);
      // the work saved as a project with a repository (the Git tab's Create a project from this work…)
      await tab(page, 'Git').click();
      await page.getByRole('button', { name: 'Create a project from this work…' }).click();
      const form = page.getByRole('form', { name: 'New project' });
      await form.getByLabel('Name').fill('showcase');
      await stubDialogs(app, { open: [work] });
      await form.getByRole('button', { name: 'Change…' }).click();
      await form.getByRole('checkbox', { name: /Create a git repository/ }).check();
      await form.locator('button[type=submit]').click();
      await form.waitFor({ state: 'hidden', timeout: 20_000 });
      // a first commit of it all
      await tab(page, 'Git').click();
      await gitList(page, 'Changes').locator('.git-file').first().waitFor({ timeout: 20_000 });
      await gitList(page, 'Changes').getByRole('button', { name: 'Stage all' }).click();
      await page.getByLabel('Commit message').fill('The showcase, re-assembled');
      await page.getByRole('button', { name: /^Commit/ }).click();
      await gitList(page, 'Commits').locator('li').first().waitFor();
      // then a label renamed in the listing (the project file changes) and a new file in the folder
      await tab(page, 'Listing').click();
      await goTo(page, '$0810');
      await page.keyboard.press('n');
      await page.getByLabel(/^Label at \$/).fill('init');
      await page.getByLabel(/^Label at \$/).press('Enter');
      writeFileSync(join(work, 'showcase', 'TODO.txt'), 'the scroller next\n');
      await page.waitForTimeout(2500);
      // the project file staged and shown, the new file left in Changes, a message begun
      await tab(page, 'Git').click();
      await gitList(page, 'Changes').getByRole('button', { name: 'Stage showcase.mimir.json' }).click({ timeout: 20_000 });
      await gitList(page, 'Staged').locator('.git-file').first().click();
      await until(async () => await gitList(page, 'Changes').locator('.git-file').count() > 0, 15_000);
      await page.getByLabel('Commit message').fill('Name the start-up routine');
      await page.waitForTimeout(800);
      await maskPaths(ctx);
    },
    area: page => git(page),
    callouts: [
      page => git(page).locator('.git-head'),
      page => git(page).getByLabel('Commit message'),
      page => git(page).getByRole('button', { name: /^Commit/ }),
      page => gitList(page, 'Staged'),
      page => gitList(page, 'Changes'),
      page => gitList(page, 'Remote'),
      page => gitList(page, 'Commits'),
      page => git(page).locator('.git-diff'),
    ],
  },
];
