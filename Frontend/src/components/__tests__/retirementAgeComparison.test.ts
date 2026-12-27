import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, describe, expect, it } from 'vitest';
import enAU from '../../locales/en-AU.json';
import koKR from '../../locales/ko-KR.json';
import { auCountryConfig, compareRetirementAges, krCountryConfig } from '../../utils/calculations/financialPlanOrchestrator';
import { formatCurrency } from '../../utils/formatters';
import type { FinancialProfile } from '../../utils/models/FinancialTypes';
import RetirementAgeComparison from '../RetirementAgeComparison.vue';

enableAutoUnmount(afterEach);

// Same reference household as the projection tests: retiring at 62 runs out of money, 65 holds out.
const household: FinancialProfile = {
  propertyAssets: 0,
  primaryHomeValue: 900_000,
  savings: 50_000,
  mortgageBalance: 400_000,
  superannuationBalance: 150_000,
  mortgageRate: 0.06,
  superannuationRate: 0.07,
  savingsGrowthRate: 0.025,
  propertyGrowthRate: 0.03,
  propertyRentalYield: 0.033,
  cpiGrowthRate: 0.025,
  salary: 120_000,
  partnerSalary: 0,
  expenses: 60_000,
  currentAge: 45,
  retireAge: 65,
  deathAge: 90,
  partnerAge: 45,
  partnerRetireAge: 65,
  relationshipStatus: 'single',
  isHomeowner: true
};

async function openComparison(
  profile: FinancialProfile = household,
  path = '/retirementplanner',
  locale: 'en-AU' | 'ko-KR' = 'en-AU',
  blocked = false
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/retirementplanner', component: { render: () => null } },
      { path: '/:locale(au|kr)/retirementplanner', component: { render: () => null } }
    ]
  });
  const i18n = createI18n({ legacy: false, locale, fallbackLocale: 'en-AU', messages: { 'en-AU': enAU, 'ko-KR': koKR } });
  await router.push(path);
  await router.isReady();
  return mount(RetirementAgeComparison, {
    props: { profile, countryConfig: locale === 'ko-KR' ? krCountryConfig : auCountryConfig, blocked },
    global: { plugins: [createPinia(), router, i18n] }
  });
}

const toggle = (wrapper: VueWrapper) => wrapper.get('.comparison-toggle');
const rows = (wrapper: VueWrapper) => wrapper.findAll('tbody tr');
const labelledRows = (wrapper: VueWrapper, label: string) => rows(wrapper).filter(row => row.find('th').exists() && row.get('th').text() === label);
const rowFor = (wrapper: VueWrapper, label: string) => labelledRows(wrapper, label)[0];
const cells = (wrapper: VueWrapper, label: string) => rowFor(wrapper, label).findAll('td').map(td => td.text());
const allCells = (wrapper: VueWrapper, label: string) => labelledRows(wrapper, label).map(row => row.findAll('td').map(td => td.text()));
const headers = (wrapper: VueWrapper) => wrapper.findAll('thead th').map(th => th.text());
// One group per set of assumptions; each opens with its heading row.
const groups = (wrapper: VueWrapper) => wrapper.findAll('tbody');
const groupTitles = (wrapper: VueWrapper) => groups(wrapper).map(group => group.get('.group-title').text());
const groupAssumptions = (wrapper: VueWrapper) => groups(wrapper).map(group => group.findAll('.group-assumption').map(line => line.text()));
const notices = (wrapper: VueWrapper) => wrapper.findAll('.comparison-notice').map(p => p.text());
const yearOf = (currentAge: number, age: number) => new Date().getFullYear() + age - currentAge;
const at45 = (age: number) => yearOf(45, age);

async function expand(wrapper: VueWrapper) {
  await toggle(wrapper).trigger('click');
  return wrapper;
}

describe('Retire at 62 or 65 disclosure', () => {
  it('starts collapsed and projects nothing until opened', async () => {
    const wrapper = await openComparison();
    expect(wrapper.get('#retirement-comparison-heading').text()).toBe('Retire at 62 or 65?');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
    expect(wrapper.find(`#${toggle(wrapper).attributes('aria-controls')}`).exists()).toBe(true);
    expect(wrapper.find('table').exists()).toBe(false);

    await expand(wrapper);
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('true');
    expect(wrapper.find('table').exists()).toBe(true);

    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
  });

  it('is withheld once the household is older than both ages', async () => {
    const wrapper = await openComparison({ ...household, currentAge: 66, partnerAge: 66 });
    expect(wrapper.find('.retirement-comparison').exists()).toBe(false);
    expect(wrapper.text()).toBe('');
  });
});

describe('Retire at 62 or 65 side-by-side projection', () => {
  it('shows both ages with the entered retirement age marked as the plan', async () => {
    const wrapper = await expand(await openComparison());
    expect(headers(wrapper)).toEqual(['Outcome', 'Retire at 62', 'Retire at 65 Your plan']);
    expect(wrapper.get('.plan-badge').text()).toBe('Your plan');
    expect(wrapper.get('caption').text()).toBe("Amounts in today's money");
  });

  // Figures match the shared orchestrator run on the same household at each age, deflated to today's money.
  it('shows mortgage debt at retirement, the first shortfall year and amount, or none through the horizon', async () => {
    const wrapper = await expand(await openComparison());
    expect(cells(wrapper, 'Mortgage owing at retirement')).toEqual(['$220,515', '$188,091']);
    expect(cells(wrapper, 'First cash shortfall')).toEqual([`Age 82 (${at45(82)})`, 'None through age 90']);
    expect(cells(wrapper, 'Shortfall that year')).toEqual(['$5,192', '—']);
    expect(cells(wrapper, 'First pension income')).toEqual(['Age 67', 'Age 68']);
    expect(wrapper.get('.comparison-takeaway').text()).toBe('Only retiring at 62 projects a cash shortfall.');
    expect(wrapper.text()).toContain('Side by side, using everything in your plan');
    expect(notices(wrapper)).toEqual([]);
  });

  it('summarises the gap when both ages fall short, and says so when neither does', async () => {
    const both = await expand(await openComparison({ ...household, expenses: 70_000 }));
    expect(cells(both, 'First cash shortfall')).toEqual([`Age 76 (${at45(76)})`, `Age 85 (${at45(85)})`]);
    expect(both.get('.comparison-takeaway').text()).toBe('Retiring at 62 brings the first shortfall 9 years earlier than retiring at 65.');
    const neither = await expand(await openComparison({ ...household, superannuationBalance: 250_000 }));
    expect(cells(neither, 'First cash shortfall')).toEqual(['None through age 90', 'None through age 90']);
    expect(neither.get('.comparison-takeaway').text()).toBe('Neither age projects a cash shortfall through age 90.');
  });

  it('lists each stress test with the exact rates it moved and its own figures', async () => {
    const wrapper = await expand(await openComparison());
    expect(groupTitles(wrapper)).toEqual([
      'Your plan as entered',
      'Stress test: higher mortgage interest',
      'Stress test: lower investment returns'
    ]);
    // Each moved rate gets its own line under the heading, so the visitor can see what was stressed.
    expect(groupAssumptions(wrapper)).toEqual([
      [],
      ['Mortgage Interest Rate 6% → 8%'],
      ['Expected Savings Growth Rate 2.5% → 0.5%', 'Superannuation Return Rate 7% → 5%']
    ]);
    // The second and third groups repeat the base rows under the stressed assumptions.
    expect(allCells(wrapper, 'Mortgage owing at retirement')).toEqual([
      ['$220,515', '$188,091'],
      ['$262,878', '$244,108'],
      ['$220,515', '$188,091']
    ]);
    expect(allCells(wrapper, 'First cash shortfall')).toEqual([
      [`Age 82 (${at45(82)})`, 'None through age 90'],
      [`Age 79 (${at45(79)})`, `Age 88 (${at45(88)})`],
      [`Age 74 (${at45(74)})`, `Age 82 (${at45(82)})`]
    ]);
    expect(wrapper.text()).toContain('Each stress test reruns both options with one assumption made worse.');
  });

  // A group is only a group to a screen reader if its heading names the rows that follow it.
  it('opens every row group with a full-width heading and keeps each row tied to the same age columns', async () => {
    const wrapper = await expand(await openComparison());
    expect(groups(wrapper)).toHaveLength(3);
    for (const group of groups(wrapper)) {
      const heading = group.get('tr.group-heading > th');
      expect(heading.attributes('scope')).toBe('rowgroup');
      expect(heading.attributes('colspan')).toBe('3');
      // The heading is the first row, and every row after it carries a row header and one cell per age.
      expect(group.get('tr').classes()).toContain('group-heading');
      for (const row of group.findAll('tr').slice(1)) {
        expect(row.get('th').attributes('scope')).toBe('row');
        expect(row.findAll('td')).toHaveLength(2);
      }
    }
    // A stress test with nothing to worsen still keeps its heading, above the note that explains it.
    const noMortgage = await expand(await openComparison({ ...household, mortgageBalance: 0, isHomeowner: false }));
    expect(groups(noMortgage).map(group => group.findAll('tr').length)).toEqual([5, 2, 4]);
    expect(noMortgage.get('.stress-note').attributes('colspan')).toBe('3');
  });
});

describe('ages and horizons that cannot be projected', () => {
  it('explains an age the household has passed and leaves its cells empty', async () => {
    const wrapper = await expand(await openComparison({ ...household, currentAge: 63, partnerAge: 63, retireAge: 65 }));
    expect(headers(wrapper)).toEqual(['Outcome', 'Retire at 62', 'Retire at 65 Your plan']);
    expect(notices(wrapper)).toEqual(['Age 62 has already passed. You are 63 now, so only the later age can be compared.']);
    expect(cells(wrapper, 'Mortgage owing at retirement')[0]).toBe('—');
    // With two fewer working years than the reference household, retiring at 65 now falls short at 70.
    expect(cells(wrapper, 'First cash shortfall')).toEqual(['—', `Age 70 (${yearOf(63, 70)})`]);
    expect(wrapper.find('.comparison-takeaway').exists()).toBe(false);
  });

  it('explains an age beyond the plan end age', async () => {
    const wrapper = await expand(await openComparison({ ...household, currentAge: 60, partnerAge: 60, retireAge: 62, deathAge: 64 }));
    expect(notices(wrapper)).toEqual(['Your plan ends at age 64, before age 65. Raise the plan end age to compare this option.']);
    expect(cells(wrapper, 'Mortgage owing at retirement')[1]).toBe('—');
    expect(cells(wrapper, 'First cash shortfall')[0]).toBe('None through age 64');
    expect(wrapper.find('.comparison-takeaway').exists()).toBe(false);
  });

  it('does not call a plan that ends in the retirement year "no shortfall"', async () => {
    const wrapper = await expand(await openComparison({ ...household, currentAge: 60, partnerAge: 60, retireAge: 62, deathAge: 62 }));
    expect(notices(wrapper)).toEqual([
      'Your plan ends at age 62, the retirement year itself. Raise the plan end age to see retirement years.',
      'Your plan ends at age 62, before age 65. Raise the plan end age to compare this option.'
    ]);
    expect(cells(wrapper, 'First cash shortfall')).toEqual(['Not assessable', '—']);
    expect(cells(wrapper, 'Shortfall that year')).toEqual(['—', '—']);
    expect(wrapper.find('.comparison-takeaway').exists()).toBe(false);
  });
});

describe('plans the comparison cannot fully use', () => {
  it('reports no mortgage and skips the mortgage stress test rather than repeating the base case', async () => {
    const wrapper = await expand(await openComparison({ ...household, mortgageBalance: 0, isHomeowner: false }));
    expect(notices(wrapper)).toEqual(['No mortgage']);
    expect(cells(wrapper, 'Mortgage owing at retirement')).toEqual(['No mortgage', 'No mortgage']);
    expect(wrapper.get('.stress-note').text()).toBe('No mortgage in this plan, so this test changes nothing.');
    expect(labelledRows(wrapper, 'Mortgage owing at retirement')).toHaveLength(2);
    expect(wrapper.text()).toContain('Stress test: lower investment returns');
  });

  it('adds reverse mortgage debt to the mortgage figure when the plan carries it', async () => {
    const wrapper = await expand(await openComparison({
      ...household,
      primaryHomeValue: 2_000_000,
      mortgageBalance: 300_000,
      reverseMortgagePlan: {
        enabled: true, productType: 'private', startAge: 60, initialDrawdown: 50_000, scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0, annualInterestRate: 0.06, annualFee: 0, setupFee: 0, annualRepayment: 0,
        repaymentGrowthRate: 0, payOffExistingMortgage: false
      }
    }));
    expect(cells(wrapper, 'Mortgage owing at retirement'))
      .toEqual(['$37,937 (plus $39,136 of reverse mortgage debt)', '$0 (plus $43,284 of reverse mortgage debt)']);
  });

  it('marks the figures as the last valid plan while inputs are blocked', async () => {
    const wrapper = await expand(await openComparison(household, '/retirementplanner', 'en-AU', true));
    expect(notices(wrapper)).toEqual(['Finish the highlighted inputs. This comparison uses your last valid plan.']);
    expect(cells(wrapper, 'First cash shortfall')[0]).toBe(`Age 82 (${at45(82)})`);
  });
});

describe('Korean planner', () => {
  it('uses the Korean title, labels and currency on the Korean route', async () => {
    const wrapper = await expand(await openComparison(household, '/kr/retirementplanner', 'ko-KR'));
    expect(wrapper.get('#retirement-comparison-heading').text()).toBe('62세에 은퇴할까요, 65세에 은퇴할까요?');
    expect(headers(wrapper)).toEqual(['결과', '62세 은퇴', '65세 은퇴 내 계획']);
    expect(wrapper.get('caption').text()).toBe('현재 가치 기준');
    // Korean tax rules leave this household with no ordinary mortgage at either age.
    expect(cells(wrapper, '은퇴 시 남은 주택담보대출')).toEqual(['완납', '완납']);
    const [korean62] = compareRetirementAges(household, krCountryConfig).stressTests[0].outcomes;
    expect(cells(wrapper, '그해 부족액')[0]).toBe(korean62.firstShortfall ? formatCurrency(korean62.firstShortfall.amountToday, 'kr') : '—');
    expect(groupTitles(wrapper)).toEqual([
      '입력한 계획 그대로',
      '스트레스 테스트: 주택담보대출 금리 상승',
      '스트레스 테스트: 투자 수익률 하락'
    ]);
    expect(groupAssumptions(wrapper)).toEqual([
      [],
      ['주택담보대출 금리 6% → 8%'],
      ['예상 저축 성장률 2.5% → 0.5%', '연금 잔액 증가율 7% → 5%']
    ]);
  });
});

