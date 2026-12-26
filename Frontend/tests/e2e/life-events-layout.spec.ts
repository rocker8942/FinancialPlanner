import { expect, test } from '@playwright/test';

const scenarios = [
  { width: 1025, height: 768, locale: 'au' },
  { width: 1024, height: 768, locale: 'au' },
  { width: 390, height: 844, locale: 'au' },
  { width: 320, height: 568, locale: 'au' },
  { width: 280, height: 500, locale: 'au' },
  { width: 320, height: 568, locale: 'kr' },
  { width: 280, height: 500, locale: 'kr' },
];

for (const { width, height, locale } of scenarios) {
  test(`populated Life Events fits the planner at ${width}px (${locale})`, async ({ page }) => {
    const korean = locale === 'kr';
    await page.setViewportSize({ width, height });
    await page.goto(korean ? '/kr/retirementplanner' : '/retirementplanner');

    const toggle = page.getByRole('button', { name: korean ? '생애 이벤트' : 'Life Events', exact: true });
    const section = page.locator('.form-section').filter({ has: toggle });
    const addEvent = section.getByRole('button', { name: korean ? '+ 생애 이벤트 추가' : '+ Add Life Event' });
    const cards = section.locator('.event-card');
    const metrics = () => section.evaluate(element => {
      const column = element.closest<HTMLElement>('.dashboard-right')!;
      const form = element.closest('form')!;
      const dashboard = column.parentElement!;
      const results = dashboard.querySelector('.dashboard-center')!;
      const document = element.ownerDocument.documentElement;
      return {
        formWidth: form.getBoundingClientRect().width,
        sectionWidth: element.getBoundingClientRect().width,
        resultsWidth: results.getBoundingClientRect().width,
        columnOverflow: column.scrollWidth - column.clientWidth,
        dashboardOverflow: dashboard.scrollWidth - dashboard.clientWidth,
        documentOverflow: document.scrollWidth - document.clientWidth,
      };
    });

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await addEvent.click();
    await cards.first().locator('.type-btn').click();
    const income = cards.filter({ has: page.locator('.type-btn.income') });
    const description = 'Proceeds from the sale of an investment property after retirement';
    await income.locator('.label-input').fill(description);
    const age = (row: typeof income) => row.getByRole('textbox', { name: korean ? '나이' : 'Age', exact: true });
    const amount = (row: typeof income) => row.getByRole('textbox', { name: korean ? '금액' : 'Amount', exact: true });
    await age(income).fill('60');
    await age(income).press('Enter');
    await amount(income).fill('250000');
    await amount(income).press('Enter');

    await addEvent.click();
    const expense = cards.filter({ has: page.locator('.type-btn.expense') });
    await expense.locator('.label-input').fill('Major planned expense');
    await age(expense).fill('62');
    await age(expense).press('Enter');
    await amount(expense).fill('1250000');
    await amount(expense).press('Enter');

    await page.getByRole('button', { name: korean ? '개인 프로필' : 'Personal Profile', exact: true }).click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => document.fonts.ready);
    const collapsed = await metrics();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const expanded = await metrics();
    expect(expanded).toEqual({ ...collapsed, columnOverflow: 0, dashboardOverflow: 0 });
    if (width >= 320) expect(expanded.documentOverflow).toBe(0);

    await expect(income.locator('.label-input')).toHaveValue(description);
    await expect(age(income)).toHaveValue('60');
    await expect(age(expense)).toHaveValue('62');
    await expect(amount(income)).toHaveValue(korean ? '₩250,000' : '$250,000');
    await expect(amount(expense)).toHaveValue(korean ? '₩1,250,000' : '$1,250,000');

    const sectionBounds = (await section.boundingBox())!;
    for (const control of await section.locator('input, button, label').all()) {
      const bounds = (await control.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(sectionBounds.x);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(sectionBounds.x + sectionBounds.width + 1);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    for (const row of [income, expense]) {
      expect(await amount(row).evaluate(input => input.scrollWidth - input.clientWidth)).toBeLessThanOrEqual(1);
    }
    await expense.getByTitle('Remove').click();
    await expect(cards).toHaveCount(1);
  });
}
