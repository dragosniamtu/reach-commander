import { openApplicationMenu } from '../support/application-menu';
import { expect, test } from '@playwright/test';

test('opens live system metrics from the top-right control', async ({ page }) => {
  await page.goto('/');
  await openApplicationMenu(page);
  const trigger = page.getByTestId('system-metrics-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(trigger).toHaveAttribute('data-state', 'disabled');

  await openApplicationMenu(page);

  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'System metrics' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('CPU', { exact: true })).toBeVisible();
  await expect(panel.getByText('Memory', { exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('application-menu-trigger')).toBeFocused();
});

test('keeps the compact trigger and details panel inside a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await openApplicationMenu(page);

  const trigger = page.getByTestId('system-metrics-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toContainText('System');
  await openApplicationMenu(page);
  await trigger.click();

  const panel = page.getByRole('dialog', { name: 'System metrics' });
  await expect(panel).toBeVisible();
  const bounds = await panel.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
});

test('shows a disk, its partitions and live NVIDIA readings on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const gib = 1024 ** 3;
  const gpu = {
    utilizationPercent: null, memoryUsedBytes: null, memoryTotalBytes: null,
    temperatureCelsius: null, warningTemperatureCelsius: null, criticalTemperatureCelsius: null,
    alarm: false, fault: false,
  };
  await page.route('**/api/system-metrics', route => route.fulfill({ json: {
    sampledAt: new Date().toISOString(), state: 'healthy', hostUptimeSeconds: 6400,
    cpu: { utilizationPercent: 8, temperatureCelsius: 58, alarm: false, fault: false },
    memory: { usedBytes: 3 * gib, availableBytes: 19 * gib, totalBytes: 22 * gib, utilizationPercent: 14 },
    storage: [
      { sourceId: 'disk-sda', name: 'sda · ADATA SU650', isAvailable: true,
        usedBytes: null, freeBytes: null, totalBytes: 954 * gib, utilizationPercent: null },
      { sourceId: 'partition-sda1', parentDiskId: 'disk-sda', name: 'sda1', isAvailable: true,
        usedBytes: null, freeBytes: null, totalBytes: gib / 2, utilizationPercent: null },
      { sourceId: 'partition-sda2', parentDiskId: 'disk-sda', name: 'sda2', isAvailable: true,
        usedBytes: 810 * gib, freeBytes: 127 * gib, totalBytes: 937 * gib, utilizationPercent: 86.5 },
    ],
    gpus: [
      { ...gpu, id: 'gpu-nvidia-001', vendor: 'NVIDIA', name: 'NVIDIA GeForce GTX 1050',
        utilizationPercent: 0, memoryUsedBytes: 53 * 1024 ** 2, memoryTotalBytes: 2 * gib, temperatureCelsius: 45 },
      { ...gpu, id: 'gpu-intel-001', vendor: 'Intel', name: 'Intel GPU 1' },
    ],
    fans: [{ id: 'fan-001', name: 'cpu_fan', revolutionsPerMinute: 4300, alarm: false, fault: false }],
    network: { receiveBytesPerSecond: 879, transmitBytesPerSecond: 4813 }, collectors: [],
  } }));
  await page.goto('/');
  await openApplicationMenu(page);
  const trigger = page.getByTestId('system-metrics-trigger');
  await expect(trigger).toHaveAttribute('data-state', 'healthy');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'System metrics' });
  const storage = panel.getByRole('region', { name: 'Storage' });
  await expect(storage.getByRole('article')).toHaveCount(3);
  await expect(storage.getByRole('progressbar')).toHaveCount(1);
  await expect(storage.getByText('sda · ADATA SU650')).toBeVisible();
  await expect(storage.getByText('sda2')).toBeVisible();
  const graphics = panel.getByRole('region', { name: 'Graphics' });
  await graphics.scrollIntoViewIfNeeded();
  await expect(graphics.getByText('NVIDIA GeForce GTX 1050')).toBeVisible();
  await expect(graphics.getByText('53.0 MiB / 2.0 GiB')).toBeVisible();
  await expect(graphics.getByText('0%', { exact: true })).toBeVisible();
  await expect(graphics.getByText('45°C')).toBeVisible();
  expect(await panel.locator('.metrics-scroll').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
