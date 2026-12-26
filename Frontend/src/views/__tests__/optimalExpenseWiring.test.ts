import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent, h } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import enAU from '../../locales/en-AU.json';
import HomeView from '../HomeView.vue';
import AssetInputFormRefactored from '../../components/AssetInputFormRefactored.vue';
import { optimizeExpenseToZeroNetWorth } from '../../utils/calculations/expenseOptimizer';
import { auCountryConfig, krCountryConfig } from '../../utils/calculations/financialPlanOrchestrator';
import { formatCurrency } from '../../utils/formatters';
import type { FinancialProfile } from '../../utils/financialPlan';

enableAutoUnmount(afterEach);

// The chart needs a canvas. Only the cards' input is of interest, so they render that value alone.
const summaryStub = defineComponent({
  props: { optimalExpense: { type: Number, default: null } },
  setup: props => () => h('p', { class: 'optimal-expense' }, props.optimalExpense === null ? 'none' : String(props.optimalExpense))
});

async function openPlanner(path = '/retirementplanner', stubCards = true) {
  localStorage.clear();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/retirementplanner', component: { render: () => null } },
      { path: '/:locale(au|kr)/retirementplanner', component: { render: () => null } }
    ]
  });
  await router.push(path);
  await router.isReady();
  const i18n = createI18n({ legacy: false, locale: 'en-AU', fallbackLocale: 'en-AU', messages: { 'en-AU': enAU } });
  return mount(HomeView, {
    global: {
      plugins: [createPinia(), router, i18n],
      stubs: { NetWealthChart: true, PlanComparison: true, SummaryCards: stubCards ? summaryStub : false }
    }
  });
}

const profile: FinancialProfile = {
  propertyAssets: 0,
  savings: 50000,
  mortgageBalance: 0,
  superannuationBalance: 80000,
  mortgageRate: 0.06,
  superannuationRate: 0.07,
  savingsGrowthRate: 0.025,
  propertyGrowthRate: 0.03,
  propertyRentalYield: 0.033,
  cpiGrowthRate: 0.03,
  salary: 90000,
  partnerSalary: 0,
  expenses: 42000,
  currentAge: 45,
  retireAge: 65,
  deathAge: 90,
  partnerAge: 45,
  partnerRetireAge: 65,
  relationshipStatus: 'single',
  isHomeowner: false
};

// Mortgage payments exceed this plan's income before retirement, so no spending level satisfies the cash-flow limit.
const infeasible: FinancialProfile = {
  ...profile,
  savings: 0,
  superannuationBalance: 0,
  mortgageBalance: 50000,
  salary: 0,
  expenses: 28000,
  currentAge: 30,
  partnerAge: 30
};

async function publish(wrapper: VueWrapper, plan: FinancialProfile) {
  wrapper.findComponent(AssetInputFormRefactored).vm.$emit('update', plan);
  await flushPromises();
  return wrapper.get('.optimal-expense').text();
}

describe('optimal expense card wiring', () => {
  beforeEach(() => localStorage.clear());

  it('gives the card the optimizer result for the published plan', async () => {
    const wrapper = await openPlanner();
    const result = optimizeExpenseToZeroNetWorth(profile, undefined, undefined, auCountryConfig);
    expect(result.feasible).toBe(true);

    expect(await publish(wrapper, profile)).toBe(String(result.optimalExpense));
  });

  it('uses the Korean rules on the Korean planner', async () => {
    const wrapper = await openPlanner('/kr/retirementplanner');
    const australian = optimizeExpenseToZeroNetWorth(profile, undefined, undefined, auCountryConfig).optimalExpense;
    const korean = optimizeExpenseToZeroNetWorth(profile, undefined, undefined, krCountryConfig).optimalExpense;
    expect(korean).not.toBe(australian);

    expect(await publish(wrapper, profile)).toBe(String(korean));
  });

  it('passes no amount when the optimizer finds the plan infeasible', async () => {
    const wrapper = await openPlanner();
    expect(optimizeExpenseToZeroNetWorth(infeasible, undefined, undefined, auCountryConfig).feasible).toBe(false);

    expect(await publish(wrapper, profile)).not.toBe('none');
    expect(await publish(wrapper, infeasible)).toBe('none');
  });

  // With no income, the optimizer is limited by cash flow before retirement: it suggests a token amount
  // and the plan still ends with a large balance. The card must not describe that amount as reaching zero.
  it('describes the default plan as a suggestion rather than as reaching zero', async () => {
    const wrapper = await openPlanner('/retirementplanner', false);
    const [[defaultPlan]] = wrapper.findComponent(AssetInputFormRefactored).emitted('update') as [[FinancialProfile]];
    const suggestion = optimizeExpenseToZeroNetWorth(defaultPlan, undefined, undefined, auCountryConfig);
    expect(suggestion.feasible).toBe(true);
    expect(suggestion.optimalExpense).toBe(16);
    expect(suggestion.limitingFactor).toBe('working-cash-flow');
    const years = defaultPlan.deathAge - defaultPlan.currentAge;
    const realBalance = suggestion.finalWealth / (1 + defaultPlan.cpiGrowthRate) ** years;
    expect(Math.round(realBalance)).toBe(390540);

    const optimal = wrapper.findAll('.summary-card').find(item => item.get('h3').text() === 'Optimal Expense')!;
    expect(optimal.get('.summary-value').text()).toBe(formatCurrency(suggestion.optimalExpense, 'au'));
    expect(optimal.get('.summary-subtitle').text()).toBe('Suggested annual spending');
    expect(optimal.text()).not.toMatch(/zero/i);
  });
});
