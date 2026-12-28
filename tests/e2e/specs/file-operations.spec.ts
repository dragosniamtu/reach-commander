import { openApplicationMenu } from '../support/application-menu';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

const permanentWarning =
  'This deletion is permanent, cannot be undone, and is unrecoverable.';

test.describe.serial('file operations', () => {
  test('copies multiple files, resolves a conflict with a unique name, and restores background progress', async ({ page }) => {
    const { left, right } = await openCommander(page);
    await openNested(left, ['File Ops', 'Copy Source'], 'Downloads');
    await openNested(right, ['File Ops', 'Copy Target'], 'Media');
    await selectRows(left, ['/File Ops/Copy Source/alpha.bin', '/File Ops/Copy Source/beta.bin']);

    await page.keyboard.press('F5');
    const confirmation = page.getByTestId('copy-move-dialog');
    await expect(confirmation).toContainText('2 items');
    await expect(confirmation.getByLabel('Destination path', { exact: true })).toHaveValue('/File Ops/Copy Target');
    await expect(confirmation.getByRole('button', { name: 'Edit name' })).toHaveCount(0);
    await expect(confirmation).toContainText('media:/File Ops/Copy Target');
    const conflict = confirmation.getByLabel('Conflict action for alpha.bin');
    await expect(conflict).toBeFocused();
    await conflict.selectOption('createUniqueName');
    await expect(confirmation.getByRole('button', { name: 'Start', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');

    const progress = page.getByTestId('transfer-progress-dialog');
    await progress.getByRole('button', { name: 'Background', exact: true }).click();
    await openApplicationMenu(page);
    const indicator = page.getByRole('button', { name: /Copy .*Open task details/i });
    await expect(indicator).toBeVisible();
    await indicator.click();
    await finishVisibleTask(page);

    await expect(right.locator('tr[data-path="/File Ops/Copy Target/alpha.bin"]')).toBeVisible();
    await expect(right.locator('tr[data-path="/File Ops/Copy Target/alpha (2).bin"]')).toBeVisible();
    await expect(right.locator('tr[data-path="/File Ops/Copy Target/beta.bin"]')).toBeVisible();
    await expect(left.getByText('copy-canary.txt', { exact: true })).toBeVisible();
  });

  test('moves one file, leaves its canary, and creates one directory with F7', async ({ page }) => {
    const { left, right } = await openCommander(page);
    await openNested(left, ['File Ops', 'Move Source'], 'Downloads');
    await openNested(right, ['File Ops', 'Move Target'], 'Media');
    await left.locator('tr[data-path="/File Ops/Move Source/move-me.iso"]').click();

    await page.keyboard.press('F6');
    await expect(page.getByTestId('copy-move-dialog').getByRole('button', { name: 'Start' })).toBeFocused();
    await page.keyboard.press('Enter');
    await finishVisibleTask(page);

    await expect(left.getByText('move-me.iso', { exact: true })).toHaveCount(0);
    await expect(left.getByText('move-canary.txt', { exact: true })).toBeVisible();
    await expect(right.getByText('move-me.iso', { exact: true })).toBeVisible();

    await left.focus();
    await page.keyboard.press('Backspace');
    await left.locator('tr[data-path="/File Ops/New Directory"]').dblclick();
    await page.keyboard.press('F7');
    const directoryDialog = page.getByRole('dialog', { name: 'New directory' });
    await expect(directoryDialog.getByLabel('Directory name')).toBeFocused();
    await page.keyboard.type('Family');
    await page.keyboard.press('Enter');
    await expect(left.getByText('Family', { exact: true })).toBeVisible();
  });

  test('moves a file under a new name after checking for conflicts while typing', async ({ page }) => {
    const source = join(process.env['REACHCOMMANDER_E2E_DOWNLOADS_ROOT']!, 'File Ops', 'Move Source');
    const target = join(process.env['REACHCOMMANDER_E2E_MEDIA_ROOT']!, 'File Ops', 'Move Target');
    writeFileSync(join(source, 'episode.mkv'), 'movie data');
    writeFileSync(join(target, 'taken.mkv'), 'keep this');
    mkdirSync(join(target, 'Existing folder'));
    const { left, right } = await openCommander(page);
    await openNested(left, ['File Ops', 'Move Source'], 'Downloads');
    await openNested(right, ['File Ops', 'Move Target'], 'Media');
    await left.locator('tr[data-path="/File Ops/Move Source/episode.mkv"]').click();
    await page.keyboard.press('F6');
    const dialog = page.getByTestId('copy-move-dialog');
    const destination = dialog.getByLabel('Destination path and file name', { exact: true });
    const start = dialog.getByRole('button', { name: 'Start', exact: true });
    await expect(start).toBeFocused();
    await expect(destination).toHaveValue('/File Ops/Move Target/episode.mkv');
    await dialog.getByRole('button', { name: 'Edit name' }).click();
    await page.keyboard.type('taken');
    await expect(destination).toHaveValue('/File Ops/Move Target/taken.mkv');
    await expect(dialog.getByLabel('Conflict action for taken.mkv')).toBeVisible();
    await expect(destination).toBeFocused();
    await expect(start).toBeDisabled();

    await destination.fill('../bad.mkv');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(start).toBeDisabled();
    await destination.fill('Existing folder');
    await expect(dialog.getByRole('alert')).toContainText('A folder already has that name');
    await expect(destination).toBeFocused();
    await expect(start).toBeDisabled();
    await destination.fill('/File Ops/Move Target/Season 1/Pilot.mkv');
    await expect(start).toBeEnabled();
    await expect(destination).toBeFocused();
    await expect(dialog).toContainText('media:/File Ops/Move Target/Season 1/Pilot.mkv');
    await expect(dialog).toContainText('Will create /File Ops/Move Target/Season 1 when the move starts.');
    expect(existsSync(join(target, 'Season 1'))).toBe(false);
    await destination.press('Enter');
    await finishVisibleTask(page);

    await expect(left.getByText('episode.mkv', { exact: true })).toHaveCount(0);
    await right.locator('tr[data-path="/File Ops/Move Target/Season 1"]').dblclick();
    await expect(right.getByText('Pilot.mkv', { exact: true })).toBeVisible();
    expect(readFileSync(join(target, 'Season 1', 'Pilot.mkv'), 'utf8')).toBe('movie data');
    expect(readFileSync(join(target, 'taken.mkv'), 'utf8')).toBe('keep this');
  });

  test('moves a folder into a newly typed destination directory with its name intact', async ({ page }) => {
    const source = join(process.env['REACHCOMMANDER_E2E_DOWNLOADS_ROOT']!, 'File Ops', 'Move Source', 'Series');
    const target = join(process.env['REACHCOMMANDER_E2E_MEDIA_ROOT']!, 'File Ops', 'Move Target');
    mkdirSync(source);
    writeFileSync(join(source, 'episode.mkv'), 'episode data');
    const { left, right } = await openCommander(page);
    await openNested(left, ['File Ops', 'Move Source'], 'Downloads');
    await openNested(right, ['File Ops', 'Move Target'], 'Media');
    await left.locator('tr[data-path="/File Ops/Move Source/Series"]').click();
    await page.keyboard.press('F6');
    const dialog = page.getByTestId('copy-move-dialog');
    const path = dialog.getByLabel('Destination path', { exact: true });
    await expect(path).toHaveValue('/File Ops/Move Target');
    await expect(dialog.getByRole('button', { name: 'Edit name' })).toHaveCount(0);
    await path.focus();
    await path.press('End');
    await page.keyboard.type('/New/TV');
    await expect(path).toHaveValue('/File Ops/Move Target/New/TV');
    await expect(dialog).toContainText('Will create /File Ops/Move Target/New/TV when the move starts.');
    expect(existsSync(join(target, 'New'))).toBe(false);
    await dialog.getByRole('button', { name: 'Start', exact: true }).click();
    await finishVisibleTask(page);
    await expect(left.getByText('Series', { exact: true })).toHaveCount(0);
    await expect(right.getByText('New', { exact: true })).toBeVisible();
    expect(readFileSync(join(target, 'New', 'TV', 'Series', 'episode.mkv'), 'utf8')).toBe('episode data');
    expect(existsSync(source)).toBe(false);
  });

  test('deletes to managed Trash and restores with Create Unique Name', async ({ page }) => {
    const { left } = await openCommander(page);
    await openNested(left, ['File Ops', 'Delete Source'], 'Downloads');
    await left.locator('tr[data-path="/File Ops/Delete Source/photo.jpg"]').click();
    await page.keyboard.press('F8');
    const deletion = page.getByRole('dialog', { name: 'Move to Trash' });
    await expect(deletion).not.toContainText(permanentWarning);
    await expect(deletion.getByRole('button', { name: 'Move to Trash', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await finishBackgroundTask(page, /Trash .*Open task details/i);
    await expect(left.getByText('photo.jpg', { exact: true })).toHaveCount(0);
    await expect(left.getByText('delete-canary.txt', { exact: true })).toBeVisible();

    const downloadsRoot = process.env['REACHCOMMANDER_E2E_DOWNLOADS_ROOT'];
    expect(downloadsRoot).toBeTruthy();
    writeFileSync(join(downloadsRoot!, 'File Ops', 'Delete Source', 'photo.jpg'), 'replacement photo\n');
    await left.focus();
    await page.keyboard.press('Control+R');
    await expect(left.getByText('photo.jpg', { exact: true })).toBeVisible();

    await openApplicationMenu(page);

    await page.getByTestId('toolbar-trash').click();
    const trash = page.getByRole('dialog', { name: 'Trash' });
    const row = trash.locator('.trash-row').filter({ hasText: 'photo.jpg' });
    await row.locator('input[type="checkbox"]').check();
    await trash.getByRole('button', { name: 'Restore selected' }).click();
    await trash.getByLabel(/Conflict action for .*photo\.jpg/).selectOption('createUniqueName');
    await trash.getByRole('button', { name: 'Restore now' }).click();
    await trash.getByRole('button', { name: 'Close', exact: true }).click();
    await finishBackgroundTask(page, /Restore .*Open task details/i);

    await expect(left.getByText('photo.jpg', { exact: true })).toBeVisible();
    await expect(left.getByText('photo (2).jpg', { exact: true })).toBeVisible();
    expect(readFileSync(join(downloadsRoot!, 'File Ops', 'Delete Source', 'photo.jpg'), 'utf8'))
      .toBe('replacement photo\n');
  });

  test('requires the exact warning before permanent deletion', async ({ page }) => {
    const { left } = await openCommander(page);
    await openNested(left, ['File Ops', 'Permanent Source'], 'Downloads');
    await left.locator('tr[data-path="/File Ops/Permanent Source/doomed.txt"]').click();
    await page.keyboard.press('F8');
    const deletion = page.locator('.delete-dialog');
    const permanent = deletion.getByLabel('Permanent delete');
    await permanent.check();
    await expect(deletion).toContainText(permanentWarning);
    await deletion.getByRole('button', { name: 'Delete forever' }).click();
    await finishBackgroundTask(page, /Delete .*Open task details/i);
    await expect(left.getByText('doomed.txt', { exact: true })).toHaveCount(0);
  });
});

async function openCommander(page: Page) {
  await page.goto('/');
  const left = page.getByTestId('left-panel');
  const right = page.getByTestId('right-panel');
  await left.getByTestId('source-downloads').click();
  await right.getByTestId('source-media').click();
  await expect(left.locator('.path-status')).toHaveText('Downloads:/');
  await expect(right.locator('.path-status')).toHaveText('Media:/');
  return { left, right };
}

async function openNested(panel: Locator, names: readonly string[], sourceName: string) {
  let path = '';
  for (const name of names) {
    path += `/${name}`;
    await panel.locator(`tr[data-path="${path}"]`).dblclick();
  }
  await expect(panel.locator('.path-status')).toHaveText(`${sourceName}:${path}`);
}

async function selectRows(panel: Locator, paths: readonly string[]) {
  await panel.locator(`tr[data-path="${paths[0]}"]`).click();
  for (const path of paths.slice(1)) {
    await panel.locator(`tr[data-path="${path}"]`).click({ modifiers: ['Control'] });
  }
  await expect(panel.locator('tbody tr[aria-selected="true"]')).toHaveCount(paths.length);
}

async function finishVisibleTask(page: Page, expectedSources = ['downloads', 'media']) {
  const dialog = page.getByTestId('transfer-progress-dialog');
  await expect(dialog.getByRole('button', { name: 'OK', exact: true })).toBeFocused({ timeout: 20_000 });
  const refreshes = expectedSources.map((sourceId) => page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/files' && url.searchParams.get('sourceId') === sourceId;
  }));
  await Promise.all([...refreshes, page.keyboard.press('Enter')]);
  await expect(dialog).toBeHidden();
}

async function finishBackgroundTask(page: Page, label: RegExp) {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openApplicationMenu(page);
  const indicator = page.getByRole('button', { name: label });
  await expect(indicator).toBeVisible();
  await indicator.click();
  await finishVisibleTask(page, ['downloads']);
}
