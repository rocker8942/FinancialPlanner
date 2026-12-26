import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import enAU from '../../locales/en-AU.json';
import koKR from '../../locales/ko-KR.json';
import { formatCurrency } from '../../utils/formatters';
import SummaryCards from '../SummaryCards.vue';

const projection = [
  {
    age: 30,
    wealth: 50000,
    propertyAssets: 0,
    savings: 50000,
    superannuationBalance: 0,
    pensionIncome: 0,
    totalIncome: 0,
    expenses: 30000
  },
  {
    age: 65,
    wealth: 400000,
    propertyAssets: 0,
    savings: 250000,
    superannuationBalance: 150000,
    pensionIncome: 0,
    totalIncome: 0,
    expenses: 60000
  },
  {
    age: 90,
    wealth: 0,
    propertyAssets: 0,
    savings: 0,
    superannuationBalance: 0,
    pensionIncome: 20000,
    totalIncome: 20000,
    expenses: 60000
  }
];

async function mountCards(optimalExpense: number | null, path = '/retirementplanner') {
  setActivePinia(createPinia());
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/retirementplanner', component: { render: () => null } },
      { path: '/:locale(au|kr)/retirementplanner', component: { render: () => null } }
    ]
  });
  await router.push(path);
  await router.isReady();
  const i18n = createI18n({
    legacy: false,
    locale: path.startsWith('/kr/') ? 'ko-KR' : 'en-AU',
    fallbackLocale: 'en-AU',
    messages: { 'en-AU': enAU, 'ko-KR': koKR }
  });

  return mount(SummaryCards, {
    props: {
      projection,
      currentAge: 30,
      retirementAge: 65,
      showInflationAdjusted: false,
      optimalExpense,
      cpiGrowthRate: 0.03
    },
    global: { plugins: [router, i18n] }
  });
}

function card(wrapper: VueWrapper, title: string) {
  const found = wrapper.findAll('.summary-card').find(item => item.get('h3').text() === title);
  expect(found, title).toBeDefined();
  return found!;
}

describe('optimal expense summary card', () => {
  it('shows the suggested annual spending', async () => {
    const wrapper = await mountCards(58234);

    const optimal = card(wrapper, 'Optimal Expense');
    expect(optimal.get('.summary-value').text()).toBe('$58,234');
    expect(optimal.get('.summary-subtitle').text()).toBe('Suggested annual spending');
    expect(wrapper.text()).not.toContain('End-of-plan net financial assets');
    expect(wrapper.findAll('.summary-card')).toHaveLength(4);
  });

  // The optimizer only returns spending that passes the cash-flow test before retirement, so its amount
  // can leave a large balance at the end of the plan. The card must never promise that it reaches zero.
  it.each([16, 58234])('never claims that %s reaches zero at the end of the plan', async amount => {
    const wrapper = await mountCards(amount);

    const optimal = card(wrapper, 'Optimal Expense');
    expect(optimal.get('.summary-subtitle').text()).toBe('Suggested annual spending');
    expect(optimal.text()).not.toMatch(/zero/i);
  });

  it('shows no amount when the optimizer found no feasible spending', async () => {
    const wrapper = await mountCards(null);

    const optimal = card(wrapper, 'Optimal Expense');
    expect(optimal.get('.summary-value').text()).toBe('—');
    expect(optimal.get('.summary-subtitle').text()).toBe('No feasible annual spending');
  });

  it('uses the Korean copy and currency on the Korean planner', async () => {
    const wrapper = await mountCards(58234000, '/kr/retirementplanner');

    const optimal = card(wrapper, '최적 지출');
    expect(optimal.get('.summary-value').text()).toBe(formatCurrency(58234000, 'kr'));
    expect(optimal.get('.summary-subtitle').text()).toBe('추천 연간 지출');
    expect(optimal.text()).not.toContain('0에 도달');
    expect(wrapper.text()).not.toContain('계획 종료 시 순금융자산');
  });

  it('explains a missing amount in Korean', async () => {
    const wrapper = await mountCards(null, '/kr/retirementplanner');

    const optimal = card(wrapper, '최적 지출');
    expect(optimal.get('.summary-value').text()).toBe('—');
    expect(optimal.get('.summary-subtitle').text()).toBe('실현 가능한 연간 지출 없음');
  });
});
