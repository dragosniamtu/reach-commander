import { expect, test } from '@playwright/test';
import { selectTheme } from '../support/application-menu';

test.use({ hasTouch: true, isMobile: true });

for (const theme of ['default', 'norton', 'windows95']) {
  test(`shows all seven bottom commands on phones in ${theme} theme`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await selectTheme(page, theme);
    const bar = page.getByRole('navigation', { name: 'Function key commands' });
    // Cover the longer F5 label as well as Rename when checking the compact buttons.
    await page.getByTestId('left-panel').locator('tr[data-path="/sample.7z"]').click();
    await expect(bar.locator('[data-key="F5"] span')).toHaveText('Extract');
    const buttons = bar.locator('button');
    await expect(buttons).toHaveCount(7);

    for (const width of [320, 390, 720, 844, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await bar.scrollIntoViewIfNeeded();
      const bounds = (await bar.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await bar.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);

      for (const button of await buttons.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        const layout = await button.evaluate((element) => {
          const buttonRect = element.getBoundingClientRect();
          const key = element.querySelector('kbd')!.getBoundingClientRect();
          const label = element.querySelector('span')!.getBoundingClientRect();
          return {
            contained: [key, label].every((rect) => rect.left >= buttonRect.left && rect.right <= buttonRect.right &&
              rect.top >= buttonRect.top && rect.bottom <= buttonRect.bottom),
            stacked: key.bottom <= label.top,
          };
        });
        expect(layout.contained).toBe(true);
        expect(layout.stacked).toBe(width <= 720);
      }

      await bar.getByRole('button', { name: 'F9 Menu', exact: true }).tap();
      await expect(page.getByRole('dialog', { name: 'Commander commands', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close commands', exact: true }).tap();
      if (width <= 390) {
        await page.screenshot({ path: testInfo.outputPath(`bottom-commands-${theme}-${width}.png`) });
      }
    }
  });
}

test('keeps compact command labels inside their buttons with a wide system font', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  await page.getByTestId('left-panel').locator('tr[data-path="/sample.7z"]').click();
  await page.evaluate(() => document.documentElement.style.setProperty('--font-ui', 'Verdana, sans-serif', 'important'));
  const bar = page.getByRole('navigation', { name: 'Function key commands' });
  for (const theme of ['default', 'norton', 'windows95']) {
    await selectTheme(page, theme);
    const labels = await bar.locator('button').evaluateAll((buttons) => buttons.map((button) => {
      const bounds = button.getBoundingClientRect();
      const label = button.querySelector('span')!;
      const text = label.getBoundingClientRect();
      return { label: label.textContent, buttonWidth: bounds.width, textWidth: text.width,
        contained: text.left >= bounds.left && text.right <= bounds.right };
    }));
    for (const label of labels) expect(label.contained, `${theme}: ${JSON.stringify(label)}`).toBe(true);
  }
});

test('allows a native horizontal swipe when the screen is narrower than the command strip', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native swipe injection requires Chromium CDP.');
  await page.setViewportSize({ width: 280, height: 844 });
  await page.goto('/');
  const bar = page.getByRole('navigation', { name: 'Function key commands' });
  await bar.scrollIntoViewIfNeeded();
  expect(await bar.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const bounds = (await bar.boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  const x = bounds.x + bounds.width - 20;
  const y = bounds.y + bounds.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: x - (bounds.width - 40) * step / 8, y }],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => bar.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(bar.getByRole('button', { name: 'F9 Menu', exact: true })).toBeInViewport({ ratio: 1 });
  await touch.detach();
});
