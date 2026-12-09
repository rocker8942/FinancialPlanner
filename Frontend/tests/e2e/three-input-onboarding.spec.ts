import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

const planner = '/retirementplanner';
const koreanPlanner = '/kr/retirementplanner';
const seenKey = 'financialPlannerStarterGuideSeen';
const savedKey = 'financialPlannerData_au';

test.beforeEach(async ({ page }) => {
  await page.route('https://www.googletagmanager.com/gtag/js?**', route =>
    route.fulfill({ contentType: 'application/javascript', body: '' }));
});

const field = (page: Page, id: string) => page.locator('#' + id);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const guide = (page: Page) => page.getByRole('heading', { name: 'Start with three inputs' });
const step = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });
const results = (page: Page) => step(page, 'Projection results');
const feedback = (page: Page) => page.locator('#starter-feedback');
const compare = (page: Page) => button(page, 'Compare plans');
const finish = (page: Page) => button(page, 'See my first projection');
const start = (page: Page) => button(page, 'Start guided setup');

async function enter(page: Page, id: string, value: string) {
  await field(page, id).fill(value);
  await field(page, id).press('Tab');
}

async function activate(control: Locator, mobile: boolean) {
  if (mobile) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await control.tap();
  } else {
    await control.focus();
    await control.press('Enter');
  }
}

async function expectLanding(page: Page, heading: Locator) {
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page.locator('.summary-cards-container')).toBeInViewport({ ratio: 1 });
  await expect.poll(() => heading.evaluate(element => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return box.top >= 0 && box.top <= 24 && (hit === element || element.contains(hit));
  })).toBe(true);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(name) });
}

type RecordedScroll = { heading: string; behavior: ScrollBehavior };

async function recordScrolls(page: Page) {
  await page.addInitScript(() => {
    const original = Element.prototype.scrollIntoView;
    const calls: RecordedScroll[] = [];
    Object.assign(window, { starterTestScrolls: calls });
    Element.prototype.scrollIntoView = function (this: Element, options?: boolean | ScrollIntoViewOptions) {
      if (typeof options === 'object' && options.behavior) {
        calls.push({ heading: this.id || this.className, behavior: options.behavior });
      }
      return original.call(this, options);
    };
  });
}

const scrolls = (page: Page) => page.evaluate(() =>
  (window as unknown as { starterTestScrolls: RecordedScroll[] }).starterTestScrolls);

async function fillAges(page: Page) {
  await enter(page, 'currentAge', '45');
  await enter(page, 'retireAge', '67');
}

for (const mobile of [false, true]) {
  test.describe(mobile ? '375px touch viewport' : '1440px keyboard viewport', () => {
    test.use({ viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: mobile });

    test('starts from a fresh visit, validates and corrects the plan, then focuses the real projection', async ({ page }, testInfo) => {
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await recordScrolls(page);
      await page.goto(planner);
      await expect(guide(page)).toBeVisible();
      await expect(start(page)).toBeInViewport();
      await expect(finish(page)).toHaveCount(0);
      await expect(page.getByText(/Estimate using default inputs/)).toBeVisible();
      await shot(page, testInfo, '01-start.png');

      await activate(start(page), mobile);
      const ages = step(page, 'Step 1 of 3 Your age and retirement age');
      const balances = step(page, 'Step 2 of 3 Savings and super');
      const income = step(page, 'Step 3 of 3 Yearly pay and living costs');
      const next = button(page, 'Continue');
      const back = button(page, 'Back');
      await expect(ages).toBeFocused();
      await expect(field(page, 'currentAge')).toHaveValue('');
      await expect(field(page, 'retireAge')).toHaveValue('');
      await expect(field(page, 'savings')).toBeHidden();
      await expect(button(page, 'Advanced Options')).toHaveCount(0);
      if (!mobile) {
        await page.keyboard.press('Tab');
        await expect(field(page, 'currentAge')).toBeFocused();
      }

      await activate(next, mobile);
      await expect(feedback(page)).toContainText('Enter both values');
      await expect(field(page, 'currentAge')).toBeFocused();
      await enter(page, 'currentAge', '45');
      await enter(page, 'retireAge', 'abc');
      await activate(next, mobile);
      await expect(field(page, 'retireAge')).toBeFocused();
      await expect(field(page, 'retireAge')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#retireAge-error')).toBeVisible();
      await expect(ages).toBeVisible();
      await expect(results(page)).not.toBeFocused();
      await enter(page, 'retireAge', '67');

      await activate(next, mobile);
      await expect(balances).toBeFocused();
      await expect(field(page, 'propertyAssets')).toBeHidden();
      await expect(field(page, 'superannuationBalance')).toBeVisible();
      if (mobile) {
        await expect.poll(() => balances.evaluate(element => element.getBoundingClientRect().top))
          .toBeGreaterThanOrEqual(0);
        await expect.poll(() => balances.evaluate(element => element.getBoundingClientRect().top))
          .toBeLessThanOrEqual(24);
        await expect(next).toBeInViewport({ ratio: 1 });
        await shot(page, testInfo, '02-savings-step.png');
      }
      await enter(page, 'savings', '120000');
      await enter(page, 'superannuationBalance', '75000');
      await activate(next, mobile);
      await expect(income).toBeFocused();
      await field(page, 'salary').fill('90000');
      await activate(back, mobile);
      await expect(balances).toBeFocused();
      await expect(field(page, 'savings')).toHaveValue('$120,000');
      await enter(page, 'savings', '130000');
      await activate(next, mobile);
      await expect(income).toBeFocused();
      await expect(field(page, 'savings')).toBeHidden();
      await expect(field(page, 'salary')).toHaveValue('$90,000');

      const beforeTyping = await scrolls(page);
      await field(page, 'expenses').fill('42000');
      expect(await scrolls(page)).toEqual(beforeTyping);
      await expect(results(page)).not.toBeFocused();
      await activate(finish(page), mobile);
      await expectLanding(page, results(page));
      expect((await scrolls(page)).at(-1)).toEqual({ heading: 'results-heading', behavior: 'smooth' });
      await expect(page.locator('.summary-card').filter({ hasText: 'Current Net Wealth' })).toContainText('$205,000');
      await expect(page.locator('.summary-card').filter({ hasText: 'Wealth at Retirement' })).toContainText('$985,591');
      await expect(page.getByText(/Estimate using default inputs|Showing your last valid projection/)).toHaveCount(0);
      await expect(compare(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(guide(page)).toHaveCount(0);
      await expect(finish(page)).toHaveCount(0);
      await expect(page.locator('.privacy-notice')).toBeVisible();
      if (mobile) await expect(button(page, 'View projection results')).toBeVisible();
      expect(pageErrors).toEqual([]);
      await shot(page, testInfo, '03-first-projection.png');
    });

    test('keeps returning visitors, saved plans and encrypted shared previews on the full planner', async ({ page, browser }) => {
      await page.addInitScript(() => {
        // Capture the generated link without interacting with the machine clipboard.
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (url: string) => {
          Object.assign(window, { starterTestShare: url });
        } } });
      });
      await page.goto(planner);
      await expect(guide(page)).toBeVisible();
      await page.reload();
      await expect(field(page, 'currentAge')).toBeVisible();
      await expect(guide(page)).toHaveCount(0);
      await fillAges(page);
      await expect.poll(() => page.evaluate(key => localStorage.getItem(key), savedKey)).toMatch(/^encrypted:/);
      await page.reload();
      await expect(field(page, 'currentAge')).toHaveValue('45');
      await expect(guide(page)).toHaveCount(0);
      const localPlan = await page.evaluate(key => localStorage.getItem(key), savedKey);
      await page.getByRole('button', { name: /Share Plan/ }).click();
      const sharedUrl = await page.evaluate(() =>
        (window as unknown as { starterTestShare: string }).starterTestShare);
      expect(new URL(sharedUrl).search).toBe('');
      expect(new URL(sharedUrl).hash).toMatch(/^#enc:/);
      expect(sharedUrl).not.toMatch(/currentAge|retireAge|salary|expenses/);

      const fresh = await browser.newPage({ viewport: page.viewportSize(), hasTouch: mobile });
      try {
        await fresh.route('https://www.googletagmanager.com/gtag/js?**', route => route.fulfill({ body: '' }));
        await fresh.goto(sharedUrl);
        await expect(fresh.getByText(/Shared plan preview/)).toBeVisible();
        await expect(guide(fresh)).toHaveCount(0);
        await expect(field(fresh, 'currentAge')).toHaveValue('45');
        await expect(compare(fresh)).toHaveAttribute('aria-expanded', 'false');
        expect(await fresh.evaluate(keys => keys.map(key => localStorage.getItem(key)), [seenKey, savedKey])).toEqual([null, null]);
        if (mobile) {
          await activate(button(fresh, 'View projection results'), mobile);
          await expectLanding(fresh, results(fresh));
        }
        await button(fresh, 'Return to my plan').click();
        await expect(guide(fresh)).toBeVisible();
      } finally {
        await fresh.close();
      }

      await page.goto(sharedUrl);
      await expect(page.getByText(/Shared plan preview/)).toBeVisible();
      await expect(guide(page)).toHaveCount(0);
      expect(await page.evaluate(key => localStorage.getItem(key), savedKey)).toBe(localPlan);
      await button(page, 'Return to my plan').click();
      await expect(field(page, 'currentAge')).toHaveValue('45');
      await expect(guide(page)).toHaveCount(0);
    });
  });
}

test.describe('Localized mobile guided setup', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  for (const korean of [false, true]) {
    test((korean ? 'Korean' : 'Australian') + ' advanced-error recovery and reduced-motion landing', async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await recordScrolls(page);
      await page.goto(korean ? koreanPlanner : planner);
      const tap = (name: string) => activate(button(page, name), true);
      const next = korean ? '다음' : 'Continue';
      const projection = korean ? '내 첫 재무 전망 보기' : 'See my first projection';
      const resume = korean ? '단계별 입력 계속하기' : 'Resume guided setup';
      await tap(korean ? '단계별 입력 시작' : 'Start guided setup');
      await fillAges(page);
      await tap(next);
      await enter(page, 'savings', korean ? '120000000' : '120000');
      await enter(page, korean ? 'krPensionBalance' : 'superannuationBalance', korean ? '75000000' : '75000');
      if (korean) await expect(field(page, 'superannuationBalance')).toHaveCount(0);
      await tap(next);
      await enter(page, 'salary', korean ? '90000000' : '90000');
      await enter(page, 'expenses', korean ? '42000000' : '42000');

      await tap(korean ? '전체 계획 양식 사용' : 'Use full planner');
      await button(page, korean ? '고급 옵션' : 'Advanced Options').tap();
      await enter(page, 'deathAge', '60');
      await expect(field(page, 'deathAge')).toHaveAttribute('aria-invalid', 'true');
      await tap(resume);
      await tap(projection);
      await expect(feedback(page)).toHaveText(korean
        ? '전망을 보려면 다른 항목을 수정해야 합니다.'
        : 'Another field needs attention before you can see your projection.');
      await tap(korean ? '다른 항목 확인' : 'Review other fields');
      await expect(field(page, 'deathAge')).toBeFocused();
      await expect(page.locator('#deathAge-error')).toBeVisible();
      await enter(page, 'deathAge', '90');
      await expect(field(page, 'deathAge')).not.toHaveAttribute('aria-invalid', 'true');

      await tap(resume);
      await tap(projection);
      await expectLanding(page, korean ? step(page, '재무 전망 결과') : results(page));
      expect((await scrolls(page)).at(-1)).toEqual({ heading: 'results-heading', behavior: 'instant' });
      await expect(page.locator('.summary-cards-container')).toContainText(korean ? '195,000,000' : '$195,000');
      await shot(page, testInfo, 'localized-projection.png');
    });
  }
});

test.describe('Guided age acceptance on touch screens', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  for (const korean of [false, true]) {
    test((korean ? 'Korean at 320px' : 'Australian at 375px') + ' commits a focused age on the first trusted tap', async ({ page }, testInfo) => {
      if (korean) await page.setViewportSize({ width: 320, height: 568 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(korean ? koreanPlanner : planner);
      const next = button(page, korean ? '다음' : 'Continue');
      const retirement = field(page, 'retireAge');
      await button(page, korean ? '단계별 입력 시작' : 'Start guided setup').tap();
      await next.tap();
      await expect(field(page, 'currentAge')).toBeFocused();
      await enter(page, 'currentAge', '48');

      // Log real events on the action. A user taps with the edited input still focused.
      const samples: object[] = [];
      await page.exposeFunction('recordAgeTap', (sample: object) => { samples.push(sample); });
      await next.evaluate(control => {
        for (const type of ['pointerdown', 'click']) {
          control.addEventListener(type, event => {
            const record = (window as unknown as { recordAgeTap: (sample: object) => void }).recordAgeTap;
            record({ type, trusted: event.isTrusted, focused: document.activeElement?.id, top: control.getBoundingClientRect().top });
          }, { capture: true });
        }
      });

      await retirement.fill('45');
      await expect(retirement).toBeFocused();
      await next.tap();
      await expect(retirement).toHaveAttribute('aria-invalid', 'true');
      await expect(retirement).toBeFocused();
      await expect(page.locator('#retireAge-error')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
      await shot(page, testInfo, 'invalid-first-tap.png');
      await expect.poll(() => samples).toHaveLength(2);
      expect(samples).toMatchObject([
        { type: 'pointerdown', trusted: true, focused: 'retireAge' },
        { type: 'click', trusted: true }
      ]);
      expect(samples[1]).toHaveProperty('top', (samples[0] as { top: number }).top);

      await retirement.fill('68');
      await expect(retirement).toBeFocused();
      await next.tap();
      await expect(step(page, korean ? '3단계 중 2단계 저축과 연금' : 'Step 2 of 3 Savings and super')).toBeFocused();
      await expect(retirement).toHaveAttribute('aria-invalid', 'false');
      await expect.poll(() => samples).toHaveLength(4);
      expect(samples.slice(2)).toMatchObject([
        { type: 'pointerdown', trusted: true, focused: 'retireAge' },
        { type: 'click', trusted: true }
      ]);
      expect(samples[3]).toHaveProperty('top', (samples[2] as { top: number }).top);
      await testInfo.attach('trusted-actions', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' });
      await shot(page, testInfo, 'corrected-first-tap.png');
    });
  }

  for (const age of ['65', '64']) {
    test('rejects a freshly entered retirement age of ' + age + ' for a current age of 72', async ({ page }) => {
      await page.goto(planner);
      await start(page).tap();
      await enter(page, 'currentAge', '72');
      await enter(page, 'retireAge', age);
      await button(page, 'Continue').tap();
      await expect(field(page, 'retireAge')).toHaveAttribute('aria-invalid', 'true');
      await expect(field(page, 'retireAge')).toBeFocused();
      await expect(step(page, 'Step 1 of 3 Your age and retirement age')).toBeVisible();
    });
  }

  test('preserves and accepts a historical retirement age after restoring a saved plan', async ({ page }) => {
    await page.goto(planner + '?currentAge=72&retireAge=65');
    await expect(page.getByText(/Shared plan preview/)).toBeVisible();
    await button(page, 'Replace saved plan').tap();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), savedKey)).toMatch(/^encrypted:/);
    await expect(page.getByText(/Shared plan preview/)).toHaveCount(0);
    await page.reload();
    await expect(guide(page)).toHaveCount(0);
    await expect(field(page, 'currentAge')).toHaveValue('72');
    await expect(field(page, 'retireAge')).toHaveValue('65');
    await expect(field(page, 'retireAge')).toHaveAttribute('aria-invalid', 'false');
    await enter(page, 'currentAge', '73');
    await expect(field(page, 'retireAge')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByText(/Showing your last valid projection/)).toHaveCount(0);
    await page.reload();
    await expect(field(page, 'currentAge')).toHaveValue('73');
    await expect(field(page, 'retireAge')).toHaveValue('65');
  });
});

test('commits a focused age on the first desktop mouse click', async ({ page }) => {
  await page.goto(planner);
  await start(page).click();
  await enter(page, 'currentAge', '48');
  const retirement = field(page, 'retireAge');
  const next = button(page, 'Continue');
  await retirement.fill('45');
  await expect(retirement).toBeFocused();
  await next.click();
  await expect(retirement).toHaveAttribute('aria-invalid', 'true');
  await expect(retirement).toBeFocused();
  await retirement.fill('68');
  await next.click();
  await expect(step(page, 'Step 2 of 3 Savings and super')).toBeFocused();
});
