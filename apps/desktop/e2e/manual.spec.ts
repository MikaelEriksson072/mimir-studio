/* The user manual (docs/manual) in a tab of its own: opened from the title bar and the palette, its parts with their
 * pictures and legends, its contents, its search, a picture shown larger, a link to the scripting guide, its X, and
 * the whole manual saved as one PDF where the user says. */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test } from './fixtures';
import { dialogOptions, stubDialogs, toast, waitForListing } from './helpers';

test('the user manual: a tab from the title bar with every part, its pictures and contents, a search, a picture larger, a link to the scripting guide; X goes back', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('button', { name: 'User manual', exact: true }).click();
  const manual = page.getByRole('complementary', { name: 'User manual' });
  await expect(manual).toBeVisible();
  await expect(page.getByRole('tab', { name: 'User manual' })).toHaveAttribute('aria-selected', 'true');

  // every part, its title its own heading, each listed in the contents with its number
  const parts = manual.locator('article.mn-part');
  expect(await parts.count()).toBeGreaterThanOrEqual(15);
  await expect(parts.first().getByRole('heading', { level: 1 })).toHaveText('Getting started');
  const contents = manual.getByRole('navigation', { name: 'Contents of the user manual' });
  await expect(contents.getByRole('link', { name: /^1\s*Getting started$/ })).toBeVisible();
  // the pictures are there (none missing), each with its legend's numbers
  expect(await manual.locator('img.mn-img').count()).toBeGreaterThan(20);
  await expect(manual.locator('.mn-img-missing')).toHaveCount(0);
  expect(await manual.locator('ol.mn-legend').count()).toBeGreaterThan(15);

  await test.step('a part in the contents unfolds its chapters, and a chapter is shown at the top', async () => {
    await contents.getByRole('link', { name: /^8\s*Debugging in Mimir's C64$/ }).click();
    const debugging = manual.locator('#m08');
    await expect(debugging).toBeInViewport();
    const chapter = contents.locator('a.gd-toc-sub').first();
    await expect(chapter).toBeVisible();
    await chapter.click();
    await expect(manual.locator(`[id="${(await chapter.getAttribute('href'))!.slice(1)}"]`)).toBeInViewport();
    await manual.getByRole('button', { name: 'Back' }).click();
    await expect(debugging).toBeInViewport();
  });

  await test.step('the search finds a place, Enter goes there', async () => {
    const search = manual.getByRole('searchbox', { name: 'Search the user manual' });
    await search.fill('watchpoints');
    const found = manual.getByRole('list', { name: 'Found in the user manual' });
    await expect(found.getByRole('listitem').first()).toBeVisible();
    await search.press('Enter');
    await expect(found).toBeHidden();
    await search.press('Escape');
    await expect(search).toHaveValue('');
  });

  await test.step('a picture is shown larger at a click, and Esc puts it away', async () => {
    const img = manual.locator('img.mn-img').first();
    await img.scrollIntoViewIfNeeded();
    await img.click();
    const big = page.getByRole('dialog', { name: /^Picture: / });
    await expect(big).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(big).toBeHidden();
  });

  await test.step('a link to the scripting guide opens its tab, whose X comes back to the manual', async () => {
    const link = manual.locator('a[data-guide]').first();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.getByRole('tab', { name: 'Scripting guide' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Close the guide' }).click();
    await expect(page.getByRole('tab', { name: 'User manual' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('X closes the tab and goes back to the listing', async () => {
    await manual.getByRole('button', { name: 'Close the manual' }).click();
    await expect(page.getByRole('tab', { name: 'User manual' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
  });
});

test('the user manual saved as a PDF where the user says: every part with its pictures, bookmarks and links; from its tab and from the palette', async ({ page, app }, testInfo) => {
  await waitForListing(page);
  const pagesOf = (pdf: string) => (pdf.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

  await test.step('PDF in the head of its tab asks where, and saves it there', async () => {
    const out = testInfo.outputPath('docs', 'My manual.pdf');
    mkdirSync(dirname(out), { recursive: true });
    await stubDialogs(app, { save: out });
    await page.getByRole('button', { name: 'User manual', exact: true }).click();
    const save = page.getByRole('button', { name: 'Save the manual as a PDF' });
    await save.click();
    const said = toast(page, /^Saved the user manual as a PDF, \d+ pages: .*My manual\.pdf$/);
    await expect(said).toBeVisible({ timeout: 120_000 });
    const o = (await dialogOptions(app)).at(-1);
    expect(o?.title).toBe('Save the user manual as a PDF');
    expect(o?.defaultPath).toMatch(/[\\/]Mimir Studio user manual\.pdf$/);
    const pdf = readFileSync(out).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    const pages = pagesOf(pdf);
    expect(pages).toBeGreaterThan(100);
    expect(await said.textContent()).toContain(`, ${pages} pages: `);
    expect(pdf).toMatch(/\/Outlines\s+\d+ 0 R/);
    // (the pictures are in it)
    expect((pdf.match(/\/Subtype\s*\/Image/g) ?? []).length).toBeGreaterThan(20);
  });

  await test.step('the palette saves it too', async () => {
    const out = testInfo.outputPath('docs', 'From the palette.pdf');
    await stubDialogs(app, { save: out });
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('user manual as a PDF');
    await page.keyboard.press('Enter');
    await expect(toast(page, /^Saved the user manual as a PDF, \d+ pages: .*From the palette\.pdf$/)).toBeVisible({ timeout: 120_000 });
    expect(readFileSync(out).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
