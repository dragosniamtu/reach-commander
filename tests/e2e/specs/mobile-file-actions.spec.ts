import { expect, test, type Locator, type Page } from '@playwright/test';
import { selectTheme } from '../support/application-menu';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

for (const theme of ['default', 'norton', 'windows95']) {
  test(`holds a file or folder to open Rename in ${theme} theme`, async ({ page, browserName }, testInfo) => {
    await page.goto('/');
    await selectTheme(page, theme);
    await page.setViewportSize({ width: 320, height: 844 });
    const menu = page.getByRole('menu', { name: 'File actions' });
    const dialog = page.getByTestId('single-rename-dialog');

    for (const target of [
      { pane: 'left-panel', path: '/existing.txt', name: 'existing.txt', kind: 'file' },
      { pane: 'right-panel', path: '/Movies', name: 'Movies', kind: 'folder' },
    ]) {
      const pane = page.getByTestId(target.pane);
      const row = pane.locator(`tr[data-path="${target.path}"]`);
      const currentPath = await pane.locator('.path-status').innerText();
      await holdRow(page, row, browserName === 'chromium');
      await expect(menu).toBeVisible();
      await expect(dialog).toHaveCount(0);
      await expect(pane.locator('.path-status')).toHaveText(currentPath);
      const bounds = (await menu.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
      const rename = menu.getByRole('menuitem', { name: 'Rename', exact: true });
      expect((await rename.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: testInfo.outputPath(`hold-${theme}-${target.kind}.png`) });
      await rename.tap();
      await expect(dialog).toContainText(`Rename ${target.kind}`);
      await expect(dialog.getByLabel('New name')).toHaveValue(target.name);
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap();
      await expect(dialog).toBeHidden();
    }
  });
}

test('cancels a pending hold on a tap, movement, scrolling, cancellation, or a second finger', async ({ page }) => {
  await page.goto('/');
  const row = page.getByTestId('right-panel').locator('tr[data-path="/Movies"]');
  await row.scrollIntoViewIfNeeded();
  await page.clock.install();
  const pointer = { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 80, clientY: 400 };
  for (const cancellation of ['pointerup', 'pointermove', 'scroll', 'pointercancel', 'second finger']) {
    await row.dispatchEvent('pointerdown', pointer);
    if (cancellation === 'scroll') {
      await row.locator('xpath=ancestor::div[contains(@class,"table-scroll")]').dispatchEvent('scroll');
    } else if (cancellation === 'second finger') {
      await row.dispatchEvent('pointerdown', { ...pointer, pointerId: 2, isPrimary: false });
    } else {
      await row.dispatchEvent(cancellation, { ...pointer, clientY: 440 });
    }
    await page.clock.fastForward(700);
    await expect(page.getByRole('menu', { name: 'File actions' })).toHaveCount(0);
  }
  await row.tap();
  await expect(row).toHaveAttribute('aria-selected', 'true');
});

async function holdRow(page: Page, row: Locator, nativeTouch: boolean): Promise<void> {
  await row.scrollIntoViewIfNeeded();
  // Let the list's scroll event fire before pressing. A scroll during a hold cancels the gesture.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const bounds = (await row.boundingBox())!;
  const x = bounds.x + 60;
  const y = bounds.y + 20;
  if (nativeTouch) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await expect(page.getByRole('menu', { name: 'File actions' })).toBeVisible();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
  } else {
    // Playwright's WebKit touchscreen only exposes taps; exercise the hold's pointer sequence.
    // Match WebKit's first touch ID. ID 1 belongs to the mouse, which can move after a tap.
    const pointer = { pointerType: 'touch', pointerId: 0, isPrimary: true, clientX: x, clientY: y };
    await row.dispatchEvent('pointerdown', pointer);
    await expect(page.getByRole('menu', { name: 'File actions' })).toBeVisible();
    await row.dispatchEvent('pointerup', pointer);
    await row.dispatchEvent('click', { clientX: x, clientY: y, detail: 1 });
  }
}
