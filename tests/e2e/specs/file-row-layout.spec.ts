import { selectTheme } from '../support/application-menu';
import { expect, test } from '@playwright/test';
import { longFileNameFixture } from '../support/fixture-names';

const themeStorageKey = 'reachcommander.theme.v1';

for (const theme of ['default', 'norton', 'windows95'] as const) {
  test(`centers 30px file rows and ellipsizes long names in ${theme} theme`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate((key) => localStorage.removeItem(key), themeStorageKey);
    await page.reload();

    await selectTheme(page, theme);
    await expect(page.getByTestId('theme-selector')).toHaveValue(theme);
    if (theme === 'default') {
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    } else {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }

    const panel = page.getByTestId('right-panel');
    await panel.getByTestId('source-media').click();
    await panel.locator('tr[data-path="/Movies"]').dblclick();

    const row = panel.locator(`tr[data-path="/Movies/${longFileNameFixture}"]`);
    const name = row.locator('.file-name');
    await expect(row).toBeVisible();
    await expect(name).toHaveText(longFileNameFixture);
    await expect(name).toHaveAttribute('title', longFileNameFixture);

    const layout = await row.evaluate((element) => {
      const rowRect = element.getBoundingClientRect();
      const nameElement = element.querySelector('.file-name') as HTMLElement;
      const nameContent = element.querySelector('.name-content') as HTMLElement | null;
      const contentRect = nameContent?.getBoundingClientRect();

      return {
        rowHeight: rowRect.height,
        truncated: nameElement.scrollWidth > nameElement.clientWidth,
        verticalAlignments: [...element.querySelectorAll('td')].map(
          (cell) => getComputedStyle(cell).verticalAlign,
        ),
        nameCenterDelta: contentRect
          ? Math.abs(
              contentRect.top + contentRect.height / 2 -
                (rowRect.top + rowRect.height / 2),
            )
          : Number.POSITIVE_INFINITY,
      };
    });

    expect(layout.rowHeight).toBeCloseTo(30, 0);
    expect(layout.truncated).toBe(true);
    expect(layout.verticalAlignments).toEqual(['middle', 'middle', 'middle', 'middle', 'middle']);
    expect(layout.nameCenterDelta).toBeLessThanOrEqual(1);
    await expect(panel.getByRole('combobox', { name: 'Sort files by' })).toBeHidden();
  });

  test(`reflows mobile file details and preserves sorting and navigation in ${theme} theme`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await selectTheme(page, theme);

    const left = page.getByTestId('left-panel');
    const right = page.getByTestId('right-panel');
    await right.getByTestId('source-media').click();
    const folder = right.locator('tr[data-path="/Movies"]');
    await expect(folder.locator('.extension-cell')).toHaveText('Folder');
    await expect(folder.locator('.size-cell')).toBeHidden();
    await folder.dblclick();
    await expect(right.locator('.path-status')).toHaveText('Media:/Movies');

    const longRow = right.locator(`tr[data-path="/Movies/${longFileNameFixture}"]`);
    await expect(longRow.locator('.file-name')).toHaveText(longFileNameFixture);
    await expect(longRow.locator('.extension-cell')).toHaveText('Ext: mkv');
    await expect(longRow.locator('.size-cell')).toContainText('Size:');
    await expect(longRow.locator('.date-cell')).toContainText('Modified:');
    await expect(longRow.locator('.attr-cell')).toContainText('Attr:');
    const parent = right.locator('tr.parent');
    await expect(parent.locator('.extension-cell')).toHaveText('Parent folder');
    await expect(parent.locator('.size-cell')).toBeHidden();
    await expect(parent.locator('.date-cell')).toBeHidden();
    await expect(parent.locator('.attr-cell')).toBeHidden();

    for (const width of [320, 390, 680, 900]) {
      await page.setViewportSize({ width, height: 844 });
      for (const panel of [left, right]) {
        await expect(panel.getByRole('combobox', { name: 'Sort files by' })).toBeVisible();
        await expect(panel.locator('thead')).toBeHidden();
        const bounds = await panel.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width, `${theme}, ${width}px clipped pane`).toBeLessThanOrEqual(width);
        expect(bounds!.height, 'directory rows must scroll within the pane').toBeLessThanOrEqual(500);
        const overflow = await panel.locator('.table-scroll').evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(overflow, `${theme}, ${width}px pane overflow`).toBeLessThanOrEqual(1);
      }
      const layout = await longRow.evaluate((row) => {
        const name = row.querySelector('.name-cell') as HTMLElement;
        const nameText = row.querySelector('.file-name') as HTMLElement;
        const details = [...row.querySelectorAll<HTMLElement>('td:not(.name-cell)')];
        return {
          nameBottom: name.getBoundingClientRect().bottom,
          detailTops: details.map((cell) => cell.getBoundingClientRect().top),
          nameSize: parseFloat(getComputedStyle(name).fontSize),
          detailSizes: details.map((cell) => parseFloat(getComputedStyle(cell).fontSize)),
          nameOverflow: nameText.scrollWidth - nameText.clientWidth,
          rowHeight: row.getBoundingClientRect().height,
        };
      });
      expect(layout.detailTops.every((top) => top >= layout.nameBottom)).toBe(true);
      expect(layout.detailSizes.every((size) => size < layout.nameSize)).toBe(true);
      expect(layout.nameOverflow).toBeLessThanOrEqual(1);
      expect(layout.rowHeight).toBeGreaterThanOrEqual(64);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const sort = right.getByRole('combobox', { name: 'Sort files by' });
    await sort.selectOption('extension');
    await expect(sort).toHaveValue('extension');
    await right.getByRole('button', { name: 'Sort descending', exact: true }).click();
    await expect(right.getByRole('button', { name: 'Sort ascending', exact: true })).toBeVisible();
    const visibleExtensions = await right.locator('tr:not(.parent) .extension-cell').allTextContents();
    expect(visibleExtensions.map((text) => text.trim().replace(/^Ext: /, ''))).toEqual([
      'srt', 'srt', 'srt', 'mp4', 'mkv', 'mkv', 'mkv',
    ]);
    await expect(left.getByRole('combobox', { name: 'Sort files by' })).toHaveValue('name');

    await longRow.locator('.size-cell').click();
    await expect(longRow).toHaveAttribute('aria-selected', 'true');
    await right.locator('tr[data-path="/Movies/Gladiator II.mkv"] .file-name').click({ modifiers: ['Control'] });
    await expect(right.locator('tbody tr[aria-selected="true"]')).toHaveCount(2);
    await expect(right.getByRole('table', { name: 'Directory contents' })).toBeVisible();
    await right.screenshot({ path: testInfo.outputPath(`mobile-file-list-${theme}-390.png`) });

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sort).toBeHidden();
    await expect(right.locator('th[aria-sort="descending"]')).toHaveText('Ext');
    await expect(right.locator('tbody tr[aria-selected="true"]')).toHaveCount(2);
    await parent.dblclick();
    await expect(right.locator('.path-status')).toHaveText('Media:/');
  });
}
