import { expect, test } from '@playwright/test';
import { openApplicationMenu } from '../support/application-menu';

test.use({ serviceWorkers: 'block' });

test('opens recent logs on a phone, filters locally and keeps history on refresh failure', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await openApplicationMenu(page);
  await page.getByRole('button', { name: 'Logs', exact: true }).click();
  const logs = page.getByRole('dialog', { name: 'Logs', exact: true });
  await expect(logs.getByText('ReachCommander started.')).toBeVisible();
  await expect(logs.getByRole('button', { name: 'Close' })).toBeInViewport();
  await expect(logs.getByRole('button', { name: 'Refresh' })).toBeInViewport();
  expect(await logs.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('mobile-logs.png') });

  const search = logs.getByRole('searchbox');
  await search.fill('SERVER_STARTED');
  await expect(logs.getByRole('listitem')).toHaveCount(1);
  await logs.getByLabel('Log level').selectOption('issues');
  await expect(logs.getByText('No matching events.')).toBeVisible();
  await logs.getByLabel('Log level').selectOption('all');
  await page.route('**/api/logs', route => route.fulfill({ status: 503, body: 'private error text' }));
  await logs.getByRole('button', { name: 'Refresh' }).click();
  await expect(logs.getByRole('alert')).toContainText('Could not refresh');
  await expect(logs).not.toContainText('private error text');
  await expect(logs.getByText('ReachCommander started.')).toBeVisible();
  await page.unroute('**/api/logs');
  await logs.getByRole('button', { name: 'Refresh' }).click();
  await expect(logs.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(logs).toHaveCount(0);
  await expect(page.getByTestId('application-menu-trigger')).toBeFocused();
});
