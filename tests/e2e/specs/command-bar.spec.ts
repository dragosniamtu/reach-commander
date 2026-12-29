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

    for (const [width, height] of [[320, 568], [390, 844], [720, 844], [844, 390], [1440, 844]]) {
      await page.setViewportSize({ width, height });
      await expect(bar).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.topbar')).toBeInViewport({ ratio: 1 });
      for (const pane of [page.getByTestId('left-panel'), page.getByTestId('right-panel')]) {
        await expect(pane).toBeInViewport({ ratio: 0.99 });
        await expect(pane.getByRole('tablist')).toBeInViewport({ ratio: 0.99 });
        const files = pane.locator('.table-scroll');
        await expect(files).toBeInViewport({ ratio: 0.99 });
        expect((await files.boundingBox())!.height).toBeGreaterThanOrEqual(64);
      }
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

test('scrolls files independently and keeps the commands on screen when the phone rotates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  const first = page.getByTestId('left-panel');
  const second = page.getByTestId('right-panel');
  await second.locator('tr[data-path="/Movies"]').dblclick();
  await expect(second.locator('tr[data-path="/Movies/Gladiator II.mkv"]')).toBeVisible();
  const firstList = first.locator('.table-scroll');
  const secondList = second.locator('.table-scroll');
  for (const [width, height] of [[390, 700], [568, 320], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const stacked = width < height;
    await expect(first).toHaveAccessibleName(stacked ? 'top file panel' : 'left file panel');
    await expect(second).toHaveAccessibleName(stacked ? 'bottom file panel' : 'right file panel');
    const a = (await first.boundingBox())!;
    const b = (await second.boundingBox())!;
    expect(stacked ? b.y - a.y - a.height : b.x - a.x - a.width).toBeGreaterThan(0);
    await firstList.evaluate((list) => { list.scrollTop = 0; });
    await secondList.evaluate((list) => { list.scrollTop = list.scrollHeight; });
    expect(await secondList.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
    expect(await firstList.evaluate((list) => list.scrollTop)).toBe(0);
    await expect(page.locator('.command-bar')).toBeInViewport({ ratio: 1 });
    await expect(first.getByRole('tablist')).toBeInViewport({ ratio: 1 });
    await expect(second.getByRole('tablist')).toBeInViewport({ ratio: 1 });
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
