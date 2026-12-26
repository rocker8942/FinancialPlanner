import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

// The Optimal Expense card takes the end-of-plan card's place again. Its amount is the spending
// suggestion's amount: both come from the optimizer run on the published plan. The optimizer only
// promises spending that passes the cash-flow test before retirement, so the card calls the amount a
// suggestion and never says that it reaches zero.
const planner = { au: '/retirementplanner', kr: '/kr/retirementplanner' } as const;
type Locale = keyof typeof planner;

const copy = {
  au: {
    title: 'Optimal Expense',
    subtitle: 'Suggested annual spending',
    zeroClaim: /reach zero|zero at end/i,
    unavailable: 'No feasible annual spending',
    income: 'Income and Expenses',
    assets: 'Assets',
    toggle: 'Show spending suggestion',
    apply: 'Apply suggested spending',
    inPlan: 'This amount is in your plan',
    stale: /Showing your last valid projection/,
    noFeasible: /found no spending amount that meets the cash-flow limit/,
    amount: /\$[\d,]+/,
    zero: '$0'
  },
  kr: {
    title: '최적 지출',
    subtitle: '추천 연간 지출',
    zeroClaim: /0에 도달/,
    unavailable: '실현 가능한 연간 지출 없음',
    income: '소득 및 지출',
    assets: '자산',
    toggle: '추천 지출 보기',
    apply: '추천 지출 적용',
    inPlan: '계획에 반영된 금액',
    stale: /마지막으로 유효했던 전망입니다/,
    noFeasible: /현금 흐름 한도를 충족하는 지출 금액을 찾지 못했습니다/,
    amount: /₩[\d,]+/,
    zero: '₩0'
  }
} as const;

// Korean plan amounts are entered in won, so the same figures carry three more zeros.
const scale = (locale: Locale, dollars: number) => String(dollars * (locale === 'kr' ? 1000 : 1));
const digits = (text: string) => text.replace(/\D/g, '');

const field = (page: Page, id: string) => page.locator('#' + id);

// Leaving the field is what hands the value to the planner.
async function enter(page: Page, id: string, value: string) {
  await field(page, id).fill(value);
  await field(page, id).press('Tab');
}

async function openSection(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true });
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
}

function card(page: Page, title: string) {
  return page.locator('.summary-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}
const value = (card: Locator) => card.locator('.summary-value');
const subtitle = (card: Locator) => card.locator('.summary-subtitle');

async function shot(page: Page, target: Locator, testInfo: TestInfo, name: string) {
  await target.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath(name) });
}

for (const locale of ['au', 'kr'] as const) {
  const words = copy[locale];

  for (const mobile of [false, true]) {
    test.describe(`${locale} ${mobile ? 'touch' : 'desktop'} viewport`, () => {
      test.use(mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1440, height: 900 } });

      test.beforeEach(async ({ page }) => {
        await page.route('https://www.googletagmanager.com/gtag/js?**', route =>
          route.fulfill({ contentType: 'application/javascript', body: '' }));
      });

      test('shows the annual amount, which is the spending suggestion it comes from', async ({ page }, testInfo) => {
        await page.goto(planner[locale]);
        const optimal = card(page, words.title);
        await expect(optimal.locator('h3')).toHaveText(words.title);
        await expect(subtitle(optimal)).toHaveText(words.subtitle);
        await expect(optimal).not.toContainText(words.zeroClaim);
        await expect(value(optimal)).toHaveText(words.amount);

        await openSection(page, words.income);
        await enter(page, 'salary', scale(locale, 90000));
        await enter(page, 'expenses', scale(locale, 42000));
        await expect(value(optimal)).toHaveText(words.amount);
        await expect(value(optimal)).not.toHaveText(words.zero);
        await shot(page, optimal, testInfo, 'plan.png');

        await page.getByRole('button', { name: words.toggle }).click();
        const suggested = (await page.locator('.auto-optimize-info strong').innerText()).match(words.amount)![0];
        await expect(value(optimal)).toHaveText(suggested);

        // Applying the suggestion puts the card's amount into the plan.
        await page.getByRole('button', { name: words.apply }).click();
        expect(digits(await field(page, 'expenses').inputValue())).toBe(digits(suggested));
        await expect(page.getByRole('button', { name: words.inPlan })).toBeDisabled();
        await expect(value(optimal)).toHaveText(suggested);
      });

      test('describes the default plan as a suggestion, not as reaching zero', async ({ page }, testInfo) => {
        await page.goto(planner[locale]);
        const optimal = card(page, words.title);
        await openSection(page, words.income);
        await page.getByRole('button', { name: words.toggle }).click();
        const panel = page.locator('.auto-optimize-info');
        const suggested = (await panel.locator('strong').innerText()).match(words.amount)![0];
        await expect(value(optimal)).toHaveText(suggested);
        if (locale === 'au') {
          // With no income the optimizer is limited by cash flow before retirement. It suggests a token
          // amount and the plan still ends with a large balance, so the card must not promise zero.
          await expect(value(optimal)).toHaveText('$16');
          await expect(panel).toContainText('$390,540');
          await expect(panel).toContainText(/limited by cash flow before retirement/);
        }
        await shot(page, optimal, testInfo, 'default-plan.png');
        await expect(optimal).not.toContainText(words.zeroClaim);
        await expect(subtitle(optimal)).toHaveText(words.subtitle);
      });

      test('shows no amount when no spending meets the cash-flow limit', async ({ page }, testInfo) => {
        await page.goto(planner[locale]);
        await openSection(page, words.assets);
        await enter(page, 'mortgageBalance', scale(locale, 50000));
        await openSection(page, words.income);
        await enter(page, 'expenses', scale(locale, 28000));
        const optimal = card(page, words.title);
        await expect(value(optimal)).toHaveText('—');
        await expect(subtitle(optimal)).toHaveText(words.unavailable);
        await expect(page.locator('.summary-card')).toHaveCount(4);
        await shot(page, optimal, testInfo, 'no-feasible-amount.png');

        await page.getByRole('button', { name: words.toggle }).click();
        await expect(page.getByText(words.noFeasible)).toBeVisible();
        await expect(page.getByRole('button', { name: words.apply })).toHaveCount(0);
        expect(digits(await field(page, 'expenses').inputValue())).toBe(scale(locale, 28000));
      });

      test('keeps the last valid amount while an input is incomplete', async ({ page }) => {
        await page.goto(planner[locale]);
        await openSection(page, words.income);
        await enter(page, 'salary', scale(locale, 90000));
        const optimal = card(page, words.title);
        const previous = await value(optimal).innerText();

        await field(page, 'salary').fill('90k');
        await expect(page.getByText(words.stale)).toBeVisible();
        await expect(value(optimal)).toHaveText(previous);
        await expect(subtitle(optimal)).toHaveText(words.subtitle);
      });

      if (mobile) {
        test('fits the narrow screen in both states', async ({ page }, testInfo) => {
          await page.goto(planner[locale]);
          const optimal = card(page, words.title);
          const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
          // The results follow the form on a phone, so bring the row into view before measuring it.
          await optimal.scrollIntoViewIfNeeded();
          await expect(optimal).toBeInViewport({ ratio: 1 });
          expect(await fits()).toBe(true);

          await openSection(page, words.assets);
          await enter(page, 'mortgageBalance', scale(locale, 50000));
          await openSection(page, words.income);
          await enter(page, 'expenses', scale(locale, 28000));
          await expect(subtitle(optimal)).toHaveText(words.unavailable);
          await optimal.scrollIntoViewIfNeeded();
          await expect(optimal).toBeInViewport({ ratio: 1 });
          expect(await fits()).toBe(true);
          await shot(page, optimal, testInfo, 'narrow.png');
        });
      }
    });
  }
}

test('uses the English card on the Australian locale route', async ({ page }) => {
  await page.goto('/au/retirementplanner');
  const optimal = card(page, copy.au.title);
  await expect(optimal.locator('h3')).toHaveText(copy.au.title);
  await expect(value(optimal)).toHaveText(copy.au.amount);
});
