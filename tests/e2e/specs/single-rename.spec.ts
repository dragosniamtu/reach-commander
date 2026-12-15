import { expect, test, type Page } from '@playwright/test';

test('renames one file with F4 and restores the renamed row', async ({ page }) => {
  const left = await openLabFolder(page, 'File Case');
  await left.getByText('draft.txt', { exact: true }).click();

  await page.keyboard.press('F4');
  const dialog = page.getByTestId('single-rename-dialog');
  await expect(dialog).toContainText('Rename file');
  await expect(dialog.getByLabel('New name')).toBeFocused();
  await page.keyboard.type('final.txt');
  await expect(dialog.getByTestId('single-rename-submit')).toBeEnabled();
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(left.getByText('final.txt', { exact: true })).toBeVisible();
  await expect(left.getByText('draft.txt', { exact: true })).toHaveCount(0);
  await expect(left.locator('tr[data-path="/Single Rename Lab/File Case/final.txt"]'))
    .toHaveClass(/cursor/);
});

test('respects keyboard focus on Cancel in the name dialogs', async ({ page }) => {
  const left = await openLabFolder(page, 'Conflict Case');
  await left.getByText('source.txt', { exact: true }).click();
  for (const key of ['F4', 'F7']) {
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('textbox')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  }
});

test('renames one folder from its context menu', async ({ page }) => {
  const left = await openLabFolder(page, 'Folder Case');
  await left.getByText('Old Folder', { exact: true }).click({ button: 'right' });

  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const dialog = page.getByTestId('single-rename-dialog');
  await expect(dialog).toContainText('Rename folder');
  await dialog.getByLabel('New name').fill('New Folder');
  await expect(dialog.getByTestId('single-rename-submit')).toBeEnabled();
  await dialog.getByTestId('single-rename-submit').click();

  await expect(dialog).toBeHidden();
  await expect(left.getByText('New Folder', { exact: true })).toBeVisible();
  await expect(left.getByText('Old Folder', { exact: true })).toHaveCount(0);
});

test('context Rename targets the clicked item across multi-selection and inactive panes', async ({ page }, testInfo) => {
  const left = await openLabFolder(page, 'Conflict Case');
  const target = left.locator('tr[data-path="/Single Rename Lab/Conflict Case/existing.txt"]');
  await target.click();
  await left.getByText('source.txt', { exact: true }).click({ modifiers: ['Control'] });
  await expect(left.locator('tr[aria-selected="true"]')).toHaveCount(2);

  const right = page.getByTestId('right-panel');
  await right.focus();
  await target.click({ button: 'right' });
  await page.getByRole('menu', { name: 'File actions' }).screenshot({ path: testInfo.outputPath('rename-context-menu.png') });
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const dialog = page.getByTestId('single-rename-dialog');
  await expect(dialog.getByLabel('New name')).toHaveValue('existing.txt');
  await expect(dialog.locator('.destination')).toContainText('Downloads:/Single Rename Lab/Conflict Case');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(target).toBeFocused();

  const folder = right.locator('tr[data-path="/Movies"]');
  await folder.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  await expect(dialog).toContainText('Rename folder');
  await expect(dialog.getByLabel('New name')).toHaveValue('Movies');
  await expect(dialog.locator('.destination')).toContainText('Media:/');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(folder).toBeFocused();

  await left.locator('tr.parent').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Rename', exact: true })).toBeDisabled();
});

test('treats mask-looking characters as a literal single filename', async ({ page }) => {
  const left = await openLabFolder(page, 'Literal Case');
  await left.getByText('literal.txt', { exact: true }).click();

  await page.keyboard.press('F4');
  const dialog = page.getByTestId('single-rename-dialog');
  await dialog.getByLabel('New name').fill('[N]-a+b.txt');
  await expect(dialog.getByTestId('single-rename-submit')).toBeEnabled();
  await dialog.getByTestId('single-rename-submit').click();

  await expect(dialog).toBeHidden();
  await expect(left.getByText('[N]-a+b.txt', { exact: true })).toBeVisible();
});

test('blocks a destination conflict without changing either file', async ({ page }) => {
  const left = await openLabFolder(page, 'Conflict Case');
  await left.getByText('source.txt', { exact: true }).click();

  await page.keyboard.press('F4');
  const dialog = page.getByTestId('single-rename-dialog');
  await dialog.getByLabel('New name').fill('existing.txt');

  await expect(dialog).toContainText('The destination name is already in use.');
  await expect(dialog.getByTestId('single-rename-submit')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(left.getByText('source.txt', { exact: true })).toBeVisible();
  await expect(left.getByText('existing.txt', { exact: true })).toBeVisible();
});

test('keeps F4 unavailable on a read-only source', async ({ page }) => {
  await page.goto('/');
  const left = page.getByTestId('left-panel');
  await left.getByTestId('source-archive').click();
  await left.getByText('locked.txt', { exact: true }).click();

  const rename = page.locator('[data-key="F4"]');
  await expect(rename).toBeDisabled();
  await expect(rename).toHaveAttribute('title', 'Archive is read-only.');
  await left.getByText('locked.txt', { exact: true }).click({ button: 'right' });
  const contextRename = page.getByRole('menuitem', { name: 'Rename', exact: true });
  await expect(contextRename).toBeDisabled();
  await expect(contextRename).toHaveAttribute('title', 'Archive is read-only.');
});

async function openLabFolder(page: Page, folder: string) {
  await page.goto('/');
  const left = page.getByTestId('left-panel');
  await left.getByText('Single Rename Lab', { exact: true }).dblclick();
  await left.getByText(folder, { exact: true }).dblclick();
  await expect(left.locator('.path-status')).toHaveText(`Downloads:/Single Rename Lab/${folder}`);
  return left;
}
