import { test, expect } from '@playwright/test';

test.describe('reverse mortgage presentation', () => {
  test('disabled plan keeps the current chart/table/summary output', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/retirementplanner');

    await expect(page.locator('.summary-card')).toHaveCount(4);
    await expect(page.locator('.reverse-mortgage-card')).toHaveCount(0);
    await expect(page.locator('.data-table th', { hasText: 'Reverse Mortgage' })).toHaveCount(0);
  });

  test('enabled plan presents reverse debt, equity, drawdown, and estimate wording', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/retirementplanner');

    await page.getByRole('button', { name: 'Assets' }).click();
    await page.locator('details.reverse-mortgage-section > summary').click();
    const enabledCheckbox = page.getByRole('checkbox', { name: 'Enable reverse mortgage' });
    await enabledCheckbox.check();

    await expect(page.locator('.reverse-mortgage-card')).toBeVisible();
    await expect(page.locator('.reverse-mortgage-card')).toContainText('Reverse Mortgage');
    await expect(page.locator('.reverse-mortgage-card')).toContainText('not credit or financial advice');
    await expect(page.locator('.data-table th', { hasText: 'Reverse Mortgage Debt' })).toBeVisible();
    await expect(page.locator('.data-table th', { hasText: 'Annual Interest Paid' })).toBeVisible();
    await expect(page.locator('.data-table th', { hasText: 'Drawdown' })).toBeVisible();
    await expect(page.locator('.data-table th', { hasText: 'Remaining Home Equity' })).toBeVisible();
    await expect(page.locator('.data-table')).not.toContainText('Annual Interest Rate');
    await expect(page.locator('.data-table')).not.toContainText('Initial Drawdown');
    await expect(page.locator('.reverse-mortgage-card')).toContainText('Reverse Mortgage Debt');
    await expect(page.locator('.reverse-mortgage-card')).toContainText('Remaining Home Equity');
    await expect(page.locator('.reverse-mortgage-card')).toContainText('Drawdown');
    await expect(page.locator('.chart-container canvas')).toBeVisible();
  });

  test('enabled presentation fits the 414px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 414, height: 896 });
    await page.goto('/retirementplanner');

    await page.getByRole('button', { name: 'Assets' }).click();
    await page.locator('details.reverse-mortgage-section > summary').click();
    await page.getByRole('checkbox', { name: 'Enable reverse mortgage' }).check();

    await expect(page.locator('.reverse-mortgage-card')).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('overflow-x', 'hidden');
    await expect(page.locator('.chart-container canvas')).toBeVisible();
    await page.screenshot({ path: 'test-results/reverse-mortgage-au-414.png', fullPage: true });
  });
});
