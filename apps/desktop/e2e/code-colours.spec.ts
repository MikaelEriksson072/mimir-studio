/* Settings → Code colours: a ready scheme gives the listing and the .asm source (Monaco) its colours and background;
 * a scheme copied to an own slot can be renamed and its colours changed, kept when the app starts again; Mimir's own
 * gives the theme's colours back. */
import { expect, test } from './fixtures';
import { listing, waitForListing } from './helpers';

test('Code colours: a ready scheme, an own slot changed, and Mimir\'s back', async ({ page }) => {
  await waitForListing(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  const open = async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await dialog.getByRole('tab', { name: 'Code colours', exact: true }).click();
  };
  const scheme = dialog.getByLabel('Colours of the code');
  const css = (sel: string, prop: string) => listing(page).locator(sel).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const mimirBg = await listing(page).evaluate(el => getComputedStyle(el).backgroundColor);
  const mimirMn = await css('.syn-mn', 'color');

  await test.step('the page: the ready schemes and the own slots, the colours of the one picked and a sample', async () => {
    await open();
    await expect(scheme).toHaveValue('mimir');
    await expect(scheme.locator('optgroup[label="Ready"] option')).toHaveText(['Mimir (follows the theme)', 'C64: light blue on blue', 'Green screen', 'Amber screen', 'Midnight blue', 'High contrast', 'Paper (light)']);
    await expect(scheme.locator('optgroup[label="Your own"] option')).toHaveText(['Custom 1', 'Custom 2', 'Custom 3']);
    // a ready scheme's colours are shown, not changed
    await expect(dialog.getByLabel('Opcodes as #rrggbb', { exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('A sample in these colours')).toContainText('VIC_BORDER_COLOR');
  });

  await test.step('C64: the listing and the .asm source in its colours', async () => {
    await scheme.selectOption('c64');
    await expect(dialog.getByLabel('Background as #rrggbb')).toHaveValue('#352879');
    await expect(dialog.getByLabel('A sample in these colours')).toHaveCSS('background-color', 'rgb(53, 40, 121)');
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
    await expect(listing(page)).toHaveCSS('background-color', 'rgb(53, 40, 121)');
    expect(await css('.syn-mn', 'color')).toBe('rgb(255, 255, 255)');
    expect(await css('.syn-comment', 'color')).toBe('rgb(141, 132, 214)');
    await page.getByRole('tab', { name: /\.asm$/ }).click();
    await expect(page.locator('.monaco-editor .monaco-editor-background').first()).toHaveCSS('background-color', 'rgb(53, 40, 121)');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('copied to Custom 2: renamed, comments red, the background the theme\'s; kept after a reload', async () => {
    await open();
    await expect(scheme).toHaveValue('c64');
    await dialog.getByRole('button', { name: 'Custom 2', exact: true }).click();
    await expect(scheme).toHaveValue('own2');
    await expect(dialog.getByLabel('Opcodes as #rrggbb', { exact: true })).toBeEnabled();
    await dialog.getByLabel('Name of this slot').fill('Mine');
    await dialog.getByLabel('Comments as #rrggbb').fill('#ff0000');
    await dialog.getByRole('checkbox', { name: 'The theme\'s' }).check();
    await expect(dialog.getByLabel('Background as #rrggbb')).toBeDisabled();
    await expect(scheme.locator('option:checked')).toHaveText('Mine');
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
    await expect(listing(page)).toHaveCSS('background-color', mimirBg);
    expect(await css('.syn-comment', 'color')).toBe('rgb(255, 0, 0)');
    expect(await css('.syn-mn', 'color')).toBe('rgb(255, 255, 255)');
    await page.reload();
    await waitForListing(page);
    expect(await css('.syn-comment', 'color')).toBe('rgb(255, 0, 0)');
  });

  await test.step('Mimir\'s scheme gives the theme\'s colours back; the own slot stays', async () => {
    await open();
    await expect(scheme).toHaveValue('own2');
    await scheme.selectOption('mimir');
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
    await expect(listing(page)).toHaveCSS('background-color', mimirBg);
    expect(await css('.syn-mn', 'color')).toBe(mimirMn);
    await open();
    await expect(scheme.locator('optgroup[label="Your own"] option')).toHaveText(['Custom 1', 'Mine', 'Custom 3']);
    await page.keyboard.press('Escape');
  });
});
