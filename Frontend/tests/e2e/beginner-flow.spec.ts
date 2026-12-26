import { expect, test, type Page } from '@playwright/test';

const planner = '/retirementplanner';

async function enter(page: Page, id: string, value: string) {
  const field = page.locator(`#${id}`);
  await field.fill(value);
  await field.press('Enter');
  return field;
}

async function openSection(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true });
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
}

// Compare plans starts collapsed, so its controls exist on screen only after the title opens the panel.
async function openComparison(page: Page, title = 'Compare plans') {
  const toggle = page.getByRole('button', { name: title });
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  return page.getByRole('region', { name: title });
}

function summary(page: Page, heading: string) {
  return page.locator('.summary-card').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });
}

async function seedSavedPlan(page: Page, plan: object) {
  return page.evaluate(async profile => {
    const modulePath = '/src/utils/encryption.ts';
    const { setSecureItem } = await import(modulePath);
    setSecureItem('financialPlannerData_au', profile);
    return localStorage.getItem('financialPlannerData_au');
  }, plan);
}

async function encryptedShare(page: Page, plan: object) {
  return page.evaluate(async profile => {
    const modulePath = '/src/utils/encryption.ts';
    const { generateSecureShareableUrl } = await import(modulePath);
    return generateSecureShareableUrl(profile, location.origin + location.pathname);
  }, plan);
}

const savedCiphertext = (page: Page) => page.evaluate(() => localStorage.getItem('financialPlannerData_au'));
const staleNotice = (page: Page) => page.getByText(/Showing your last valid projection/);

for (const mobile of [false, true]) {
  test.describe(mobile ? 'touch viewport' : 'desktop viewport', () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      permissions: ['clipboard-read', 'clipboard-write']
    });

    test('keeps a valid projection and saved draft through incomplete and invalid edits', async ({ page }) => {
      await page.goto(planner);
      await enter(page, 'currentAge', '45');
      await openSection(page, 'Income and Expenses');
      await enter(page, 'salary', '$90,000');
      await enter(page, 'expenses', '42000');
      const retirement = summary(page, 'Wealth at Retirement');
      const previous = await retirement.locator('.summary-value').innerText();
      expect(previous).not.toBe('$0');
      await page.locator('#salary').fill('90k');
      await expect(page.getByText(/Showing your last valid projection/)).toBeVisible();
      await page.locator('#salary').press('Enter');
      await expect(page.locator('#salary')).toHaveValue('90k');
      await expect(page.locator('#salary')).toHaveAttribute('aria-describedby', /salary-error/);
      await expect(page.locator('#salary-error')).toContainText('Enter a complete number');
      await expect(retirement.locator('.summary-value')).toHaveText(previous);
      await page.locator('#salary').fill('90.');
      await page.locator('#salary').press('Tab');
      await expect(page.locator('#salary')).toHaveValue('90.');
      await expect(page.locator('#salary-error')).toContainText('Enter a complete number');
      await expect(retirement.locator('.summary-value')).toHaveText(previous);
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#salary')).toHaveValue('$90,000');
      await openSection(page, 'Personal Profile');
      await enter(page, 'retireAge', '20');
      await expect(page.locator('#retireAge-error')).toContainText('at or after current age');
      await expect(retirement.locator('.summary-value')).toHaveText(previous);
      await page.reload();
      await expect(page.locator('#retireAge')).toHaveValue('65');
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#salary')).toHaveValue('$90,000');
      await enter(page, 'salary', '$90,000.25');
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#salary')).toHaveValue('$90,000.25');
    });

    test('previews direct and same-document shares until explicitly replaced', async ({ page, context }) => {
      await page.goto(planner);
      await enter(page, 'currentAge', '45');
      await page.getByRole('button', { name: /share/i }).click();
      await expect(page.getByText(/Link copied/i)).toBeVisible();
      const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
      expect(sharedUrl).toContain('/retirementplanner#enc:');
      await enter(page, 'currentAge', '52');
      await page.evaluate(hash => { window.location.hash = hash; }, new URL(sharedUrl).hash);
      await expect(page.locator('#currentAge')).toHaveValue('45');
      await expect(page.getByText(/Shared plan preview\. Your saved plan/)).toBeVisible();
      await enter(page, 'currentAge', '46');
      await page.getByRole('button', { name: 'Return to my plan' }).click();
      await expect(page.locator('#currentAge')).toHaveValue('52');

      const fresh = await context.newPage();
      await fresh.goto(sharedUrl);
      await expect(fresh.locator('#currentAge')).toHaveValue('45');
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('52');
      await fresh.getByRole('button', { name: 'Replace saved plan' }).click();
      await expect(fresh).toHaveURL(/\/retirementplanner$/);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('45');
    });

    test('reports the applied suggestion and preserves spending across toggles', async ({ page }) => {
      await page.goto(planner);
      await openSection(page, 'Income and Expenses');
      const toggle = page.getByRole('button', { name: 'Show spending suggestion' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByText(/end balance differs from zero/i)).toBeVisible();
      const residual = await page.locator('.auto-optimize-info p').first().innerText();
      const money = residual.match(/\$[\d,]+/)?.[0];
      expect(money).toBeTruthy();
      await expect(page.locator('#expenses')).toHaveValue('$0');
      // The summary card and the suggestion come from the same optimizer, so they name the same amount.
      const suggested = (await page.locator('.auto-optimize-info strong').innerText()).match(/\$[\d,]+/)![0];
      await expect(summary(page, 'Optimal Expense').locator('.summary-value')).toHaveText(suggested);
      await page.getByRole('button', { name: 'Apply suggested spending' }).click();
      await expect(summary(page, 'Optimal Expense').locator('.summary-value')).toHaveText(suggested);
      // The plan now ends at the balance the suggestion projected.
      await expect(page.locator('table.data-table tbody tr').last()).toContainText(money!);
      await enter(page, 'salary', '90000');
      await enter(page, 'expenses', '42000');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await toggle.click();
      await expect(page.locator('#expenses')).toHaveValue('$42,000');
    });

    test('shows no applicable optimizer amount when a mortgage makes the working constraint infeasible', async ({ page }) => {
      await page.goto(planner);
      await openSection(page, 'Assets');
      await enter(page, 'mortgageBalance', '50000');
      await openSection(page, 'Income and Expenses');
      await enter(page, 'expenses', '28000');
      await page.getByRole('button', { name: 'Show spending suggestion' }).click();
      await expect(page.getByText(/found no spending amount that meets the cash-flow limit/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Apply suggested spending' })).toHaveCount(0);
      await expect(page.locator('#expenses')).toHaveValue('$28,000');
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#expenses')).toHaveValue('$28,000');
    });

    test('guides first-time input and models an income gap without blocking the plan', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText('Get an automatic projection')).toBeVisible();
      await page.locator('.hero').getByRole('button', { name: 'Open the retirement simulator' }).click();
      await expect(page.getByRole('heading', { name: 'Start with three inputs' })).toBeVisible();
      await expect(page.getByText(/Estimate using default inputs/)).toBeVisible();
      if (mobile) {
        await page.getByRole('button', { name: 'View projection results' }).click();
        await expect(page.getByRole('heading', { name: 'Projection results' })).toBeFocused();
        await expect(page.getByRole('heading', { name: 'Projection results' })).toBeInViewport();
      }
      await enter(page, 'currentAge', '45');
      await openSection(page, 'Assets');
      await enter(page, 'savings', '120000');
      await enter(page, 'superannuationBalance', '75000');
      await openSection(page, 'Income and Expenses');
      await expect(page.getByText(/including employer super/)).toBeVisible();
      await enter(page, 'salary', '90000');
      await enter(page, 'expenses', '70000');
      const warning = page.getByRole('status').filter({ hasText: /Annual spending exceeds/ });
      await expect(warning).toHaveCount(1);
      await expect(warning).toContainText('draws on available savings');
      await expect(page.locator('#expenses')).toHaveAttribute('aria-invalid', 'false');
      await expect(page.getByText(/Estimate using default inputs/)).toHaveCount(0);
      await warning.getByRole('button', { name: 'View projection results' }).click();
      await expect(page.getByRole('heading', { name: 'Projection results' })).toBeFocused();
      await expect(page.locator('.chart-container canvas')).toBeVisible();
      await expect(page.locator('.data-table tbody tr').filter({ has: page.getByRole('cell', { name: '46', exact: true }) })).toContainText('$70,000');
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#expenses')).toHaveValue('$70,000');
    });

    test('shows the starter guide on the first planner visit only', async ({ page }) => {
      const guide = page.getByRole('heading', { name: 'Start with three inputs' });
      // Negative checks must wait for the planner to render, or they pass before the guide could appear.
      const plannerReady = () => expect(page.locator('#currentAge')).toBeVisible();
      const seen = () => page.evaluate(() => localStorage.getItem('financialPlannerStarterGuideSeen'));
      const resetToNewcomer = () => page.evaluate(keys => keys.forEach(key => localStorage.removeItem(key)),
        ['financialPlannerStarterGuideSeen', 'financialPlannerData_au']);
      await page.goto(planner);
      await expect(guide).toBeVisible();
      await enter(page, 'currentAge', '45');
      await expect.poll(() => savedCiphertext(page)).not.toBeNull();
      await expect(guide).toBeVisible();
      await page.reload();
      await plannerReady();
      await expect(guide).toHaveCount(0);
      await expect(page.locator('#currentAge')).toHaveValue('45');
      if (mobile) {
        const results = page.getByRole('button', { name: 'View projection results' });
        await expect(results).toBeVisible();
        await results.click();
        await expect(page.getByRole('heading', { name: 'Projection results' })).toBeFocused();
      }

      await resetToNewcomer();
      await page.reload();
      await expect(guide).toBeVisible();
      expect(await savedCiphertext(page)).toBeNull();
      await page.reload();
      await plannerReady();
      await expect(guide).toHaveCount(0);
      expect(await seen()).toBe('1');

      await resetToNewcomer();
      await seedSavedPlan(page, { currentAge: 46, retireAge: 66, savings: 400000 });
      await page.reload();
      await plannerReady();
      await expect(guide).toHaveCount(0);
      await expect(page.locator('#currentAge')).toHaveValue('46');

      await resetToNewcomer();
      await page.goto(await encryptedShare(page, { currentAge: 45 }));
      await expect(page.getByText(/Shared plan preview/)).toBeVisible();
      await expect(guide).toHaveCount(0);
      expect(await seen()).toBeNull();
      await page.goto(planner);
      await expect(guide).toBeVisible();

      await resetToNewcomer();
      await page.goto(`${planner}?currentAge=45&retirementAge=65`);
      await expect(page.getByRole('button', { name: 'Return to my plan' })).toBeVisible();
      await expect(guide).toHaveCount(0);
      expect(await seen()).toBeNull();
      await page.getByRole('button', { name: 'Return to my plan' }).click();
      await expect(guide).toBeVisible();
      await page.reload();
      await plannerReady();
      await expect(guide).toHaveCount(0);
    });

    test('compares a pinned plan at a common age in today’s money', async ({ page }) => {
      await page.goto(planner);
      await enter(page, 'currentAge', '45');
      await openSection(page, 'Assets');
      await enter(page, 'savings', '120000');
      await enter(page, 'superannuationBalance', '75000');
      await openSection(page, 'Income and Expenses');
      await enter(page, 'salary', '90000');
      await enter(page, 'expenses', '42000');
      const comparison = await openComparison(page);
      await page.getByRole('button', { name: 'Pin baseline' }).click();
      await expect(comparison.getByRole('combobox', { name: 'Compare at age' })).toHaveValue('65');
      await comparison.getByRole('combobox', { name: 'Compare at age' }).selectOption('67');
      const row = comparison.getByRole('row', { name: /Total net wealth at age 67/ });
      const pinnedWealth = await row.getByRole('cell').first().innerText();
      await openSection(page, 'Personal Profile');
      await enter(page, 'retireAge', '67');
      await expect(row.getByRole('cell').first()).toHaveText(pinnedWealth);
      await expect(row.getByRole('cell').last()).not.toHaveText(pinnedWealth);
      await page.getByRole('button', { name: 'Nominal Values' }).click();
      await expect(row.getByRole('cell').first()).toHaveText(pinnedWealth);
      await expect(comparison.getByText("Amounts in today's money")).toBeVisible();
      await expect(comparison.getByRole('row', { name: /Plan horizon/ })).toContainText('Ages 45–90');

      await openSection(page, 'Income and Expenses');
      await enter(page, 'expenses', '1000000');
      const shortfall = comparison.getByRole('row', { name: /First funding shortfall/ });
      await expect(shortfall.getByRole('cell').last()).toContainText('Age 46');
      await openSection(page, 'Advanced Options');
      await expect(page.getByText(/default: 3%/).filter({ hasText: 'property value' })).toBeVisible();
      await enter(page, 'propertyGrowthRate', '8');
      await page.getByRole('button', { name: 'Reset to Defaults' }).click();
      await expect(page.locator('#propertyGrowthRate')).toHaveValue('3');
      await expect(comparison.getByRole('row', { name: /Property Growth Rate/ }).getByRole('cell').last()).toHaveText('3%');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1440);
    });

    test('starts Compare plans collapsed and keeps a pinned baseline when it is collapsed again', async ({ page }) => {
      const toggle = page.getByRole('button', { name: 'Compare plans' });
      const comparison = page.getByRole('region', { name: 'Compare plans' });
      const pin = comparison.getByRole('button', { name: 'Pin baseline' });
      const clear = comparison.getByRole('button', { name: 'Clear baseline' });
      const horizon = comparison.getByRole('row', { name: /Plan horizon/ });
      await page.goto(planner);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toHaveAttribute('aria-controls', 'comparison-details');
      await expect(pin).toBeHidden();
      await expect(horizon).toBeHidden();
      const collapsedHeight = (await comparison.boundingBox())!.height;
      expect(collapsedHeight).toBeLessThan(80);

      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(pin).toBeVisible();
      await expect(horizon).toBeVisible();
      expect((await comparison.boundingBox())!.height).toBeGreaterThan(collapsedHeight * 2);

      await enter(page, 'currentAge', '45');
      await openSection(page, 'Income and Expenses');
      await enter(page, 'salary', '90000');
      await enter(page, 'expenses', '42000');
      await pin.click();
      const row = comparison.getByRole('row', { name: /Total net wealth at age 65/ });
      await expect(row.getByRole('cell')).toHaveCount(2);
      const pinnedWealth = await row.getByRole('cell').first().innerText();
      await enter(page, 'expenses', '50000');
      await expect(row.getByRole('cell').first()).toHaveText(pinnedWealth);
      await expect(row.getByRole('cell').last()).not.toHaveText(pinnedWealth);

      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toContainText('Baseline pinned');
      await expect(row).toBeHidden();
      await expect(clear).toBeHidden();
      expect((await comparison.boundingBox())!.height).toBeLessThan(80);

      if (mobile) await toggle.tap();
      else await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(clear).toBeVisible();
      await expect(comparison.getByRole('combobox', { name: 'Compare at age' })).toHaveValue('65');
      await expect(row.getByRole('cell').first()).toHaveText(pinnedWealth);

      // The open state and the baseline live only in the page, so a fresh load is compact again.
      await page.reload();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).not.toContainText('Baseline pinned');
      await expect(horizon).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1440);
    });

    test('restores a legacy profile and rejects invalid saved data and links', async ({ page }) => {
      await page.goto(planner);
      const legacy = {
        currentAge: 46, retireAge: 66, expenses: 28000, savings: 400000,
        lifeEvents: [{ id: 'past', age: 45, type: 'expense', label: 'Historical expense', amount: 400000 }]
      };
      await seedSavedPlan(page, legacy);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('46');
      await expect(page.locator('#retireAge')).toHaveValue('66');
      await openSection(page, 'Assets');
      await expect(page.locator('#savings')).toHaveValue('$400,000');
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#expenses')).toHaveValue('$28,000');
      await enter(page, 'salary', '90000');
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#expenses')).toHaveValue('$28,000');
      await expect(page.locator('#salary')).toHaveValue('$90,000');
      await openSection(page, 'Assets');
      await expect(page.locator('#savings')).toHaveValue('$400,000');
      await openSection(page, 'Life Events');
      await expect(page.locator('#event-age-past')).toHaveValue('45');
      const stored = await savedCiphertext(page);
      await page.goto(`${planner}?currentAge=46&retirementAge=17`);
      await expect(page.getByText('This link could not load a valid plan.', { exact: false })).toBeVisible();
      await expect(page.locator('#retireAge')).toHaveValue('66');
      await page.goto(`${planner}#enc:invalid`);
      await expect(page.locator('#retireAge')).toHaveValue('66');
      await expect(page.getByText('This link could not load a valid plan.', { exact: false })).toBeVisible();
      expect(await savedCiphertext(page)).toBe(stored);
      await page.goto(`${planner}?currentAge=45&retirementAge=65`);
      await expect(page.getByRole('button', { name: 'Return to my plan' })).toBeVisible();
      await expect(page.locator('#currentAge')).toHaveValue('45');
      await page.getByRole('button', { name: 'Return to my plan' }).click();
      await expect(page.locator('#currentAge')).toHaveValue('46');

      const invalidSaved = await seedSavedPlan(page, { ...legacy, lifeEvents: [null] });
      await page.goto(planner);
      await expect(page.getByText(/Your saved plan contains invalid data/)).toBeVisible();
      await expect(page.locator('#currentAge')).toHaveValue('30');
      await enter(page, 'currentAge', '47');
      expect(await savedCiphertext(page)).toBe(invalidSaved);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('30');
      await enter(page, 'currentAge', '47');
      await page.getByRole('button', { name: 'Replace saved plan' }).click();
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('47');

      const retired = { ...legacy, currentAge: 70, retireAge: 65 };
      await seedSavedPlan(page, retired);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('70');
      await expect(page.locator('#retireAge')).toHaveValue('65');
      await openSection(page, 'Income and Expenses');
      await enter(page, 'expenses', '29000');
      await page.reload();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#expenses')).toHaveValue('$29,000');
      await page.goto(`${planner}?currentAge=70&retirementAge=65`);
      await expect(page.getByText(/Shared plan preview/)).toBeVisible();
      await page.goto(await encryptedShare(page, retired));
      await expect(page.getByText(/Shared plan preview/)).toBeVisible();
      await page.getByRole('button', { name: 'Replace saved plan' }).click();
      await expect(page).toHaveURL(/\/retirementplanner$/);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('70');
      await expect(page.locator('#retireAge')).toHaveValue('65');
      await openSection(page, 'Life Events');
      await expect(page.locator('#event-age-past')).toHaveValue('45');
    });

    test('skips invalid inactive inputs for autosave and shared replacement and validates reactivation', async ({ page }) => {
      await page.goto(planner);
      await openSection(page, 'House Purchase Plan');
      const house = page.locator('.house-purchase-form input[type=checkbox]');
      await house.check();
      await enter(page, 'purchasePrice', '400000');
      await enter(page, 'purchasePrice', '40k');
      await expect(staleNotice(page)).toBeVisible();
      await house.uncheck();
      await expect(staleNotice(page)).toHaveCount(0);
      await house.check();
      await expect(page.locator('#purchasePrice-error')).toBeVisible();
      await house.uncheck();

      await openSection(page, 'Personal Profile');
      await page.getByRole('radio', { name: 'Couple', exact: true }).check();
      await openSection(page, 'Income and Expenses');
      await enter(page, 'partnerSalary', '51000');
      await enter(page, 'partnerSalary', '51k');
      await expect(staleNotice(page)).toBeVisible();
      await openSection(page, 'Personal Profile');
      await page.getByRole('radio', { name: 'Single', exact: true }).check();
      await expect(staleNotice(page)).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole('radio', { name: 'Single', exact: true })).toBeChecked();
      await page.getByRole('radio', { name: 'Couple', exact: true }).check();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#partnerSalary')).toHaveValue('$51,000');
      await openSection(page, 'House Purchase Plan');
      await expect(house).not.toBeChecked();
      await house.check();
      await expect(page.locator('#purchasePrice')).toHaveValue('$400,000');
      await house.uncheck();

      const stored = await savedCiphertext(page);
      await page.goto(await encryptedShare(page, {
        currentAge: 62, isHomeowner: true, primaryHomeValue: 700000, partnerSalary: null,
        housePurchasePlan: { enabled: false, purchaseAge: 65, purchasePrice: null, downPaymentPercent: 20 },
        reverseMortgagePlan: { enabled: true, productType: 'heas', governmentFortnightlyPayment: 250 }
      }));
      await expect(page.getByText(/Shared plan preview/)).toBeVisible();
      await openSection(page, 'Assets');
      await page.locator('details.reverse-mortgage-section > summary').click();
      const product = page.locator('details.reverse-mortgage-section select');
      await enter(page, 'reverseMortgageGovernmentFortnightlyPayment', '250x');
      const replace = page.getByRole('button', { name: 'Replace saved plan' });
      await expect(replace).toBeDisabled();
      await product.selectOption('private');
      await expect(staleNotice(page)).toHaveCount(0);
      await expect(replace).toBeEnabled();
      expect(await savedCiphertext(page)).toBe(stored);
      await product.selectOption('heas');
      await expect(page.locator('#reverseMortgageGovernmentFortnightlyPayment-error')).toBeVisible();
      await product.selectOption('private');
      await replace.click();
      await expect(page).toHaveURL(/\/retirementplanner$/);
      await page.reload();
      await expect(page.locator('#currentAge')).toHaveValue('62');
      await openSection(page, 'Assets');
      await page.locator('details.reverse-mortgage-section > summary').click();
      await expect(product).toHaveValue('private');
      await product.selectOption('heas');
      await expect(page.locator('#reverseMortgageGovernmentFortnightlyPayment')).toHaveValue('$250');
    });

    test('can correct the start age when switching from Private to HEAS in a saved or shared plan', async ({ page }) => {
      await page.goto(planner);
      await enter(page, 'currentAge', '62');
      await page.getByRole('checkbox', { name: 'I own my home' }).check();
      const details = page.locator('details.reverse-mortgage-section');
      const product = details.locator('select');
      const age = page.getByRole('textbox', { name: 'Start Age', exact: true });
      async function openReverseMortgage() {
        await openSection(page, 'Assets');
        await details.locator('summary').click();
      }
      await openReverseMortgage();
      await enter(page, 'primaryHomeValue', '700000');
      await page.getByRole('checkbox', { name: 'Enable reverse mortgage' }).check();
      await enter(page, 'reverseMortgageStartAge', '65');
      await expect(staleNotice(page)).toHaveCount(0);
      const privateSaved = await savedCiphertext(page);
      await product.selectOption('heas');
      await expect(age).toHaveValue('65');
      await expect(page.locator('#reverseMortgageStartAge-error')).toContainText('67 or older');
      expect(await savedCiphertext(page)).toBe(privateSaved);
      await enter(page, 'reverseMortgageStartAge', '67');
      await enter(page, 'reverseMortgageGovernmentFortnightlyPayment', '250');
      await expect(staleNotice(page)).toHaveCount(0);
      await page.reload();
      await openReverseMortgage();
      await expect(product).toHaveValue('heas');
      await expect(age).toHaveValue('67');
      await expect(page.locator('#reverseMortgageGovernmentFortnightlyPayment')).toHaveValue('$250');

      const heasSaved = await savedCiphertext(page);
      await page.goto(await encryptedShare(page, {
        currentAge: 62, isHomeowner: true, primaryHomeValue: 700000,
        reverseMortgagePlan: { enabled: true, productType: 'private', startAge: 65 }
      }));
      await page.reload();
      await openReverseMortgage();
      await product.selectOption('heas');
      const replace = page.getByRole('button', { name: 'Replace saved plan' });
      await expect(replace).toBeDisabled();
      await expect(page.locator('#reverseMortgageStartAge-error')).toBeVisible();
      await enter(page, 'reverseMortgageStartAge', '68');
      await expect(replace).toBeEnabled();
      expect(await savedCiphertext(page)).toBe(heasSaved);
      await replace.click();
      await expect(page).toHaveURL(/\/retirementplanner$/);
      await page.reload();
      await openReverseMortgage();
      await expect(product).toHaveValue('heas');
      await expect(age).toHaveValue('68');
    });

    test('excludes a retained partner salary while Single and reuses it when Couple is restored', async ({ page }) => {
      await page.goto(`${planner}?partnerSalary=51000`);
      const coupleRadio = page.getByRole('radio', { name: 'Couple', exact: true });
      const singleRadio = page.getByRole('radio', { name: 'Single', exact: true });
      const income = page.locator('.income-summary .value');
      const warning = page.getByText(/Annual spending exceeds/);
      const suggestion = page.locator('.auto-optimize-info strong');
      await expect(coupleRadio).toBeChecked();
      await openSection(page, 'Income and Expenses');
      await expect(income).toHaveText('$39,713');
      await enter(page, 'expenses', '28000');
      await expect(warning).toHaveCount(0);
      await page.getByRole('button', { name: 'Show spending suggestion' }).click();
      await expect(suggestion).toBeVisible();
      const coupleSuggestion = await suggestion.innerText();
      await openSection(page, 'Personal Profile');
      await singleRadio.check();
      await openSection(page, 'Income and Expenses');
      await expect(income).toHaveText('$0');
      await expect(warning).toContainText('$28,000');
      await expect(suggestion).not.toHaveText(coupleSuggestion);
      const singleSuggestion = await suggestion.innerText();
      await page.getByRole('button', { name: 'Replace saved plan' }).click();

      await expect(page).toHaveURL(/\/retirementplanner$/);
      await page.reload();
      await expect(singleRadio).toBeChecked();
      await openSection(page, 'Income and Expenses');
      await expect(income).toHaveText('$0');
      await expect(suggestion).toHaveText(singleSuggestion);
      await openSection(page, 'Personal Profile');
      await coupleRadio.check();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#partnerSalary')).toHaveValue('$51,000');
      await expect(income).toHaveText('$39,713');
      await expect(warning).toHaveCount(0);
      await expect(suggestion).toHaveText(coupleSuggestion);
      await page.reload();
      await expect(coupleRadio).toBeChecked();
      await openSection(page, 'Income and Expenses');
      await expect(page.locator('#partnerSalary')).toHaveValue('$51,000');
      await expect(income).toHaveText('$39,713');
    });

    test('marks accepted past events and rejects new or changed historical ages', async ({ page }) => {
      await page.goto(planner);
      const stored = await seedSavedPlan(page, {
        currentAge: 30, savings: 400000, expenses: 28000,
        lifeEvents: [{ id: 'historical', age: 28, type: 'expense', label: 'Prior expense', amount: 400000 }]
      });
      await page.reload();
      const retirement = summary(page, 'Wealth at Retirement').locator('.summary-value');
      const previous = await retirement.innerText();
      await openSection(page, 'Life Events');
      const historical = page.locator('.event-card').filter({ has: page.locator('#event-age-historical') });
      const historicalNote = 'Past event. Excluded from the projection.';
      await expect(historical.getByText(historicalNote)).toBeVisible();
      await enter(page, 'event-age-historical', '29');
      await expect(page.locator('#event-age-historical-error')).toContainText('from your current age');
      await expect(historical.getByText(historicalNote)).toHaveCount(0);
      await expect(retirement).toHaveText(previous);
      expect(await savedCiphertext(page)).toBe(stored);
      await enter(page, 'event-age-historical', '28');
      await expect(historical.getByText(historicalNote)).toBeVisible();

      await page.locator('.life-events-form .add-btn').click();
      const addedField = page.locator('input[id^="event-age-"]:not(#event-age-historical)');
      await addedField.fill('29');
      await addedField.press('Tab');
      await expect(addedField).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText('Enter a whole age from your current age through the end of the plan.')).toBeVisible();
      await expect(retirement).toHaveText(previous);
      await addedField.fill('33');
      await addedField.press('Enter');
      await expect(staleNotice(page)).toHaveCount(0);
      await page.reload();
      await openSection(page, 'Life Events');
      await expect(addedField).toHaveValue('33');
      await expect(page.locator('#event-age-historical')).toHaveValue('28');
      await expect(historical.getByText(historicalNote)).toBeVisible();
    });

    test('compares closing cash after same-year income when reporting the first annual shortfall', async ({ page }) => {
      await page.goto(planner);
      await openSection(page, 'Income and Expenses');
      await enter(page, 'expenses', '10000');
      await openComparison(page);
      await page.getByRole('button', { name: 'Pin baseline' }).click();
      const shortfall = page.getByRole('row', { name: /First funding shortfall/ });
      await expect(shortfall.getByRole('cell').first()).toContainText('Age 31');
      await openSection(page, 'Life Events');
      await page.locator('.life-events-form .add-btn').click();
      await page.locator('.event-card .type-btn').click();
      const age = page.locator('.event-card input[id^=event-age-]');
      await age.fill('31');
      await age.press('Enter');
      const amount = page.getByRole('textbox', { name: 'Amount', exact: true });
      await amount.fill('11000');
      await amount.press('Enter');
      await expect(shortfall.getByRole('cell').first()).toContainText('Age 31');
      await expect(shortfall.getByRole('cell').last()).toContainText('Age 32');
    });

    test('runs the Korean flow and keeps shared links on the Korean route', async ({ page }) => {
      await page.goto('/kr');
      await page.locator('.hero').getByRole('button', { name: 'Open the retirement simulator' }).click();
      await expect(page.getByRole('heading', { name: '세 가지부터 입력하세요' })).toBeVisible();
      await enter(page, 'currentAge', '45');
      await openSection(page, '자산');
      await enter(page, 'krPensionBalance', '₩50,000,000');
      await openSection(page, '소득 및 지출');
      await enter(page, 'salary', '60000000');
      await enter(page, 'expenses', '25000000');
      await expect(page.locator('#expenses')).toHaveValue('₩25,000,000');
      await openComparison(page, '계획 비교');
      await page.getByRole('button', { name: '기준 계획 고정' }).click();
      await expect(page.getByRole('row', { name: /65세 총 순자산/ })).toBeVisible();
      await page.locator('.share-btn').click();
      const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
      expect(sharedUrl).toContain('/kr/retirementplanner#enc:');
      await page.goto(sharedUrl);
      await expect(page.getByRole('button', { name: '저장된 계획 교체' })).toBeVisible();
      await openSection(page, '자산');
      await expect(page.locator('#krPensionBalance')).toHaveValue('₩50,000,000');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1440);
    });

    test('retains a reverse mortgage and validates optional plan inputs', async ({ page }) => {
      await page.goto(planner);
      await enter(page, 'currentAge', '62');
      await page.getByRole('checkbox', { name: 'I own my home' }).check();
      await openSection(page, 'Assets');
      await enter(page, 'primaryHomeValue', '700000');
      await page.locator('details.reverse-mortgage-section > summary').click();
      await page.getByRole('checkbox', { name: 'Enable reverse mortgage' }).check();
      await enter(page, 'reverseMortgageInitialDrawdown', '40000');
      await expect(page.locator('.reverse-mortgage-card')).toContainText('$40,000');
      await page.reload();
      await expect(page.locator('.reverse-mortgage-card')).toContainText('$40,000');

      await openSection(page, 'House Purchase Plan');
      await page.locator('.house-purchase-form input[type=checkbox]').check();
      await enter(page, 'purchasePrice', '70k');
      await expect(page.locator('#purchasePrice')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(/Showing your last valid projection/)).toBeVisible();
      await enter(page, 'purchasePrice', '70000');
      await expect(page.locator('#purchasePrice')).toHaveValue('$70,000');
      await openSection(page, 'Life Events');
      await page.locator('.life-events-form .add-btn').click();
      const eventAmount = page.getByRole('textbox', { name: 'Amount', exact: true });
      await eventAmount.fill('1200abc');
      await eventAmount.press('Enter');
      await expect(eventAmount).toHaveAttribute('aria-invalid', 'true');
      await eventAmount.fill('1,200');
      await eventAmount.press('Enter');
      await page.reload();
      await openSection(page, 'Life Events');
      await expect(eventAmount).toHaveValue('$1,200');
    });
  });
}

test('starts Compare plans collapsed on each localized planner route', async ({ page }) => {
  await page.goto('/kr/retirementplanner');
  const korean = page.getByRole('button', { name: '계획 비교' });
  const pinKorean = page.getByRole('button', { name: '기준 계획 고정' });
  await expect(korean).toHaveAttribute('aria-expanded', 'false');
  await expect(pinKorean).toBeHidden();
  await korean.press('Enter');
  await expect(korean).toHaveAttribute('aria-expanded', 'true');
  await expect(pinKorean).toBeVisible();

  await page.goto('/au/retirementplanner');
  const australian = page.getByRole('button', { name: 'Compare plans' });
  await expect(australian).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Pin baseline' })).toBeHidden();
  await expect(korean).toHaveCount(0);
});

test('shows the starter guide once per browser across the localized planner routes', async ({ page }) => {
  const korean = page.getByRole('heading', { name: '세 가지부터 입력하세요' });
  const australian = page.getByRole('heading', { name: 'Start with three inputs' });
  await page.goto('/kr/retirementplanner');
  await expect(korean).toBeVisible();
  await page.goto('/au/retirementplanner');
  await expect(page.locator('#currentAge')).toBeVisible();
  await expect(australian).toHaveCount(0);
  await page.goto('/kr/retirementplanner');
  await expect(page.locator('#currentAge')).toBeVisible();
  await expect(korean).toHaveCount(0);
});
