import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

// Reference household shared with the unit tests in src/**/__tests__/retirementAgeComparison.test.ts:
// age 45, $900k home with a $400k mortgage at 6%, $50k savings, $150k super, $120k pay, $60k spending,
// retiring at 65 with the plan ending at 90. CPI is lowered from the 3% form default to the 2.5% those tests
// assume, so every figure below is the one the shared calculation returns for that household.
const planner = '/retirementplanner';
const koreanPlanner = '/kr/retirementplanner';
const savedKey = (korean: boolean) => `financialPlannerData_${korean ? 'kr' : 'au'}`;

test.beforeEach(async ({ page }) => {
  await page.route('https://www.googletagmanager.com/gtag/js?**', route =>
    route.fulfill({ contentType: 'application/javascript', body: '' }));
});

const field = (page: Page, id: string) => page.locator('#' + id);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const panel = (page: Page) => page.locator('.retirement-comparison');
const toggle = (page: Page) => panel(page).locator('.comparison-toggle');
const notices = (page: Page) => panel(page).locator('.comparison-notice');

async function enter(page: Page, id: string, value: string) {
  await field(page, id).fill(value);
  await field(page, id).press('Tab');
}

async function activate(control: Locator, mobile: boolean) {
  if (mobile) {
    await control.tap();
  } else {
    await control.focus();
    await control.press('Enter');
  }
}

// Section headers are ordinary buttons with the keyboard and touch targets on phones.
async function openSection(page: Page, name: string, mobile: boolean) {
  const header = button(page, name);
  await activate(header, mobile);
  await expect(header).toHaveAttribute('aria-expanded', 'true');
}

// A first visit shows the starter guide above the full planner, so every field is already available.
async function enterHousehold(page: Page, mobile: boolean, korean = false) {
  const sections = korean ? ['자산', '소득 및 지출', '고급 옵션', '개인 프로필'] : ['Assets', 'Income and Expenses', 'Advanced Options', 'Personal Profile'];
  await enter(page, 'currentAge', '45');
  await enter(page, 'retireAge', '65');
  await page.getByRole('checkbox', { name: korean ? '자가 주택 소유' : 'I own my home' }).check();

  await openSection(page, sections[0], mobile);
  await enter(page, 'primaryHomeValue', korean ? '900000000' : '900000');
  await enter(page, 'mortgageBalance', korean ? '400000000' : '400000');
  await enter(page, 'savings', korean ? '50000000' : '50000');
  await enter(page, korean ? 'krPensionBalance' : 'superannuationBalance', korean ? '150000000' : '150000');

  await openSection(page, sections[1], mobile);
  await enter(page, 'salary', korean ? '120000000' : '120000');
  await enter(page, 'expenses', korean ? '60000000' : '60000');

  await openSection(page, sections[2], mobile);
  await enter(page, 'cpiGrowthRate', '2.5');
  await expect(field(page, 'cpiGrowthRate')).toHaveValue('2.5');
  await openSection(page, sections[3], mobile);
  // The edits autosave once typing settles; later checks compare against this saved plan.
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), savedKey(korean))).toMatch(/^encrypted:/);
}

// Cells of the row labelled `label` in the stress-test group `group`; 0 is the visitor's own assumptions.
async function cells(page: Page, label: string, group = 0) {
  return panel(page).locator('tbody').nth(group).locator('tr')
    .filter({ has: page.locator('th', { hasText: label }) })
    .locator('td')
    .evaluateAll(nodes => nodes.map(node => node.textContent?.trim() ?? ''));
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(name) });
}

async function fitsViewport(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const box = (await panel(page).locator('table').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

// Every currency amount renders on one line; a number split across lines cannot be read.
async function expectWholeAmounts(page: Page) {
  const lineCounts = await panel(page).locator('tbody td').evaluateAll(cells => cells.flatMap(cell => {
    const text = cell.textContent?.trim() ?? '';
    if (!/^[$₩][\d,]+$/.test(text)) return [];
    const range = document.createRange();
    range.selectNodeContents(cell);
    return [range.getClientRects().length];
  }));
  expect(lineCounts.length).toBeGreaterThan(0);
  expect(lineCounts).toEqual(lineCounts.map(() => 1));
}

const yearAt45 = (age: number) => new Date().getFullYear() + age - 45;

// Each group opens with a full-width heading that sits directly above its own rows, and the next group
// starts only after a clear break, so no figure can read as belonging to the group above it.
async function expectGroupedLayout(page: Page) {
  const layout = await panel(page).locator('tbody').evaluateAll(nodes => nodes.map(group => {
    const box = (element: Element) => element.getBoundingClientRect();
    const table = box(group.closest('table')!);
    const heading = box(group.querySelector('.group-heading th')!);
    const rows = [...group.querySelectorAll('tr:not(.group-heading)')];
    // Bottom of the last line of text rather than of the row, because the row carries the space after it.
    const lastRow = rows[rows.length - 1];
    const textBottom = Math.max(...[...lastRow.querySelectorAll('th, td')].flatMap(cell => {
      const text = document.createRange();
      text.selectNodeContents(cell);
      return [...text.getClientRects()].map(rect => rect.bottom);
    }));
    return {
      spansTable: Math.abs(heading.left - table.left) <= 1 && Math.abs(heading.right - table.right) <= 1,
      rowsBelowHeading: rows.every(row => box(row).top >= heading.bottom - 1),
      headingTop: heading.top,
      textBottom
    };
  }));
  expect(layout).toHaveLength(3);
  for (const [index, group] of layout.entries()) {
    expect(group.spansTable).toBe(true);
    expect(group.rowsBelowHeading).toBe(true);
    if (index > 0) expect(group.headingTop - layout[index - 1].textBottom).toBeGreaterThanOrEqual(16);
  }
}

// The heading band has to stay a visible band in the dark theme as well as the light one.
async function expectBandDistinctInDarkTheme(page: Page, mobile: boolean) {
  await activate(page.locator('button[title="Switch to dark mode"]:visible'), mobile);
  const theme = await panel(page).evaluate(node => ({
    dark: document.documentElement.classList.contains('dark'),
    card: getComputedStyle(node).backgroundColor,
    band: getComputedStyle(node.querySelector('.group-heading th')!).backgroundColor
  }));
  expect(theme.dark).toBe(true);
  expect(theme.band).not.toBe(theme.card);
}

for (const mobile of [false, true]) {
  test.describe(mobile ? '375px touch viewport' : '1280px keyboard viewport', () => {
    test.use({ viewport: mobile ? { width: 375, height: 812 } : { width: 1280, height: 900 }, hasTouch: mobile });

    test('opens the comparison under Compare plans and projects the entered household at 62 and 65', async ({ page }, testInfo) => {
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.goto(planner);
      await enterHousehold(page, mobile);
      const savedPlan = await page.evaluate(key => localStorage.getItem(key), savedKey(false));

      // Collapsed on load, directly below Compare plans, with nothing projected yet.
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(panel(page).locator('table')).toBeHidden();
      const compareBox = (await button(page, 'Compare plans').boundingBox())!;
      const toggleBox = (await toggle(page).boundingBox())!;
      expect(toggleBox.y).toBeGreaterThanOrEqual(compareBox.y + compareBox.height - 1);
      expect(Math.abs(toggleBox.x - compareBox.x)).toBeLessThanOrEqual(1);

      await activate(toggle(page), mobile);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
      const table = panel(page).locator('table');
      await expect(table).toBeVisible();
      await expect(table.locator('caption')).toHaveText("Amounts in today's money");
      await expect(table.locator('thead th')).toHaveText(['Outcome', 'Retire at 62', 'Retire at 65 Your plan']);
      await expect(panel(page).locator('.plan-badge')).toHaveText('Your plan');

      expect(await cells(page, 'Mortgage owing at retirement')).toEqual(['$220,515', '$188,091']);
      expect(await cells(page, 'First cash shortfall')).toEqual([`Age 82 (${yearAt45(82)})`, 'None through age 90']);
      expect(await cells(page, 'Shortfall that year')).toEqual(['$5,192', '—']);
      expect(await cells(page, 'First pension income')).toEqual(['Age 67', 'Age 68']);
      await expect(panel(page).locator('.comparison-takeaway')).toHaveText('Only retiring at 62 projects a cash shortfall.');
      await expect(notices(page)).toHaveCount(0);

      // Three row groups under the same two age columns: the plan as entered, then each stress test
      // naming the exact rates it moved, and each group carries its own figures.
      const rowGroups = panel(page).locator('tbody');
      await expect(rowGroups).toHaveCount(3);
      await expect(rowGroups.locator('.group-title')).toHaveText([
        'Your plan as entered',
        'Stress test: higher mortgage interest',
        'Stress test: lower investment returns'
      ]);
      await expect(rowGroups.nth(1).locator('.group-assumption')).toHaveText(['Mortgage Interest Rate 6% → 8%']);
      await expect(rowGroups.nth(2).locator('.group-assumption')).toHaveText([
        'Expected Savings Growth Rate 2.5% → 0.5%',
        'Superannuation Return Rate 7% → 5%'
      ]);
      expect(await cells(page, 'Mortgage owing at retirement', 1)).toEqual(['$262,878', '$244,108']);
      expect(await cells(page, 'First cash shortfall', 1)).toEqual([`Age 79 (${yearAt45(79)})`, `Age 88 (${yearAt45(88)})`]);
      expect(await cells(page, 'First cash shortfall', 2)).toEqual([`Age 74 (${yearAt45(74)})`, `Age 82 (${yearAt45(82)})`]);
      await panel(page).scrollIntoViewIfNeeded();
      await fitsViewport(page);
      await expectWholeAmounts(page);
      await expectGroupedLayout(page);
      await shot(page, testInfo, 'retirement-comparison.png');
      await expectBandDistinctInDarkTheme(page, mobile);
      await expectWholeAmounts(page);
      await shot(page, testInfo, 'retirement-comparison-dark.png');

      // Opening the comparison changed neither the entered retirement age nor the saved plan.
      await expect(field(page, 'currentAge')).toHaveValue('45');
      await expect(field(page, 'retireAge')).toHaveValue('65');
      expect(await page.evaluate(key => localStorage.getItem(key), savedKey(false))).toBe(savedPlan);

      await activate(toggle(page), mobile);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(table).toBeHidden();
      expect(pageErrors).toEqual([]);
    });
  });
}

test.describe('Ages the household has passed or left unfinished', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('explains a passed age, holds the last valid plan while an input is blocked, and withdraws once both ages pass', async ({ page }, testInfo) => {
    await page.goto(planner);
    await enterHousehold(page, false);
    await activate(toggle(page), false);
    await expect(panel(page).locator('table')).toBeVisible();
    await expect(notices(page)).toHaveCount(0);

    await enter(page, 'currentAge', '63');
    await expect(notices(page)).toHaveText(['Age 62 has already passed. You are 63 now, so only the later age can be compared.']);
    expect(await cells(page, 'Mortgage owing at retirement')).toEqual(['—', expect.stringMatching(/^\$[\d,]+$/)]);
    expect(await cells(page, 'First cash shortfall')).toEqual(['—', `Age 70 (${new Date().getFullYear() + 70 - 63})`]);
    await expect(panel(page).locator('.comparison-takeaway')).toHaveCount(0);

    // An unfinished edit keeps the previous figures and says so.
    await enter(page, 'currentAge', 'abc');
    await expect(field(page, 'currentAge')).toHaveAttribute('aria-invalid', 'true');
    await expect(notices(page)).toHaveText([
      'Finish the highlighted inputs. This comparison uses your last valid plan.',
      'Age 62 has already passed. You are 63 now, so only the later age can be compared.'
    ]);
    expect(await cells(page, 'First cash shortfall')).toEqual(['—', `Age 70 (${new Date().getFullYear() + 70 - 63})`]);
    await panel(page).scrollIntoViewIfNeeded();
    await shot(page, testInfo, 'passed-age-and-blocked-input.png');

    // Past both ages, there is nothing left to choose.
    await enter(page, 'currentAge', '66');
    await enter(page, 'retireAge', '67');
    await expect(panel(page)).toHaveCount(0);
  });
});

test.describe('Korean planner on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('uses the Korean title, headings and won amounts', async ({ page }, testInfo) => {
    await page.goto(koreanPlanner);
    await enterHousehold(page, true, true);
    await activate(toggle(page), true);
    await expect(panel(page).locator('h3')).toHaveText('62세에 은퇴할까요, 65세에 은퇴할까요?');
    await expect(panel(page).locator('thead th')).toHaveText(['결과', '62세 은퇴', '65세 은퇴 내 계획']);
    await expect(panel(page).locator('caption')).toHaveText('현재 가치 기준');
    for (const text of await cells(page, '은퇴 시 남은 주택담보대출')) {
      expect(text === '완납' || text === '주택담보대출 없음' || /^₩[\d,]+$/.test(text), text).toBe(true);
    }
    await expect(panel(page).locator('.group-title')).toHaveText([
      '입력한 계획 그대로',
      '스트레스 테스트: 주택담보대출 금리 상승',
      '스트레스 테스트: 투자 수익률 하락'
    ]);
    await expect(panel(page).locator('tbody').nth(1).locator('.group-assumption')).toHaveText(['주택담보대출 금리 6% → 8%']);
    await panel(page).scrollIntoViewIfNeeded();
    await fitsViewport(page);
    await expectWholeAmounts(page);
    await expectGroupedLayout(page);
    await shot(page, testInfo, 'korean-retirement-comparison.png');
  });
});
