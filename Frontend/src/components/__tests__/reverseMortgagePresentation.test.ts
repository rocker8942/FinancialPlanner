import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createRouter, createMemoryHistory } from 'vue-router';
import { beforeEach, describe, expect, it } from 'vitest';
import enAU from '../../locales/en-AU.json';
import koKR from '../../locales/ko-KR.json';
import SummaryCards from '../SummaryCards.vue';
import AssetsForm from '../forms/AssetsForm.vue';

const projection = [
  {
    age: 65,
    wealth: 700000,
    propertyAssets: 900000,
    savings: 100000,
    superannuationBalance: 50000,
    pensionIncome: 0,
    totalIncome: 0,
    expenses: 40000,
    reverseMortgageCappedSettlementDebt: 0,
    reverseMortgageRemainingHomeEquity: 900000,
    reverseMortgageInitialDrawdown: 100000,
    reverseMortgageScheduledDrawdown: 0
  },
  {
    age: 70,
    wealth: 650000,
    propertyAssets: 950000,
    savings: 80000,
    superannuationBalance: 40000,
    pensionIncome: 0,
    totalIncome: 0,
    expenses: 42000,
    reverseMortgageCappedSettlementDebt: 180000,
    reverseMortgageRemainingHomeEquity: 770000,
    reverseMortgageInitialDrawdown: 0,
    reverseMortgageScheduledDrawdown: 25000
  }
];

async function mountSummary(reverseMortgageEnabled: boolean, path = '/retirementplanner') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/retirementplanner', component: { template: '<div />' } }
    ]
  });
  const i18n = createI18n({
    legacy: false,
    locale: 'en-AU',
    fallbackLocale: 'en-AU',
    messages: { 'en-AU': enAU, 'ko-KR': koKR }
  });

  await router.push(path);
  await router.isReady();

  return mount(SummaryCards, {
    props: {
      projection,
      currentAge: 65,
      retirementAge: 65,
      showInflationAdjusted: false,
      optimalExpense: 40000,
      cpiGrowthRate: 0.03,
      reverseMortgageEnabled
    },
    global: {
      plugins: [router, i18n]
    }
  });
}

describe('reverse mortgage summary presentation', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('shows debt, remaining equity, drawdown, and translated estimate disclaimer when enabled', async () => {
    const wrapper = await mountSummary(true);
    const text = wrapper.text();

    expect(text).toContain('Reverse Mortgage Plan (Australia only)');
    expect(text).toContain('Remaining Home Equity');
    expect(text).toContain('$180,000');
    expect(text).toContain('$770,000');
    expect(text).toContain('$100,000');
    expect(text).toContain('Reverse Mortgage Debt');
    expect(text).toContain('Remaining Home Equity');
    expect(text).toContain('Drawdown');
    expect(text).not.toContain('Annual Interest Rate');
    expect(text).not.toContain('Initial Drawdown');
    expect(text).toContain(enAU.form.assets.reverse_mortgage.disclaimer);
    expect(text).not.toContain('form.assets.reverse_mortgage.disclaimer');
    expect(text).not.toContain('home.footer_disclaimer');
  });

  it('keeps the existing four-card output when disabled', async () => {
    const wrapper = await mountSummary(false);

    expect(wrapper.findAll('.summary-card')).toHaveLength(4);
    expect(wrapper.text()).not.toContain('Reverse Mortgage Plan (Australia only)');
  });

  it('keeps enabled reverse mortgage presentation independent of the current route', async () => {
    const wrapper = await mountSummary(true, '/');
    const text = wrapper.text();

    expect(wrapper.find('.reverse-mortgage-card').exists()).toBe(true);
    expect(text).toContain('Reverse Mortgage Plan (Australia only)');
    expect(text).toContain(enAU.form.assets.reverse_mortgage.disclaimer);
  });
});

describe('reverse mortgage form constraints', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('rejects a start age below 60 and explains the home-value and LVR constraints', async () => {
    const i18n = createI18n({
      legacy: false,
      locale: 'en-AU',
      fallbackLocale: 'en-AU',
      messages: { 'en-AU': enAU, 'ko-KR': koKR }
    });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/retirementplanner', component: { template: '<div />' } }]
    });
    await router.push('/retirementplanner');
    await router.isReady();

    const wrapper = mount(AssetsForm, {
      props: {
        currentAge: 50,
        deathAge: 90,
        modelValue: {
          propertyAssets: 900000,
          primaryHomeValue: 123456,
          savings: 0,
          mortgageBalance: 0,
          superannuationBalance: 0,
          partnerSuperBalance: 0,
          krPensionBalance: 0,
          reverseMortgagePlan: {
            enabled: true,
            startAge: 59,
            initialDrawdown: 0,
            scheduledAnnualDrawdown: 0,
            drawdownGrowthRate: 0,
            annualInterestRate: 0.08,
            annualFee: 0,
            setupFee: 0,
            annualRepayment: 0,
            repaymentGrowthRate: 0,
            payOffExistingMortgage: false
          }
        }
      },
      global: {
        plugins: [i18n, router]
      }
    });

    await wrapper.get('#reverseMortgageStartAge').trigger('focus');

    expect((wrapper.get('#primaryHomeValue').element as HTMLInputElement).value).toBe('$123,456');
    await wrapper.get('#primaryHomeValue').setValue('$234,567');
    await wrapper.get('#primaryHomeValue').trigger('blur');
    const updates = wrapper.emitted('update:modelValue') ?? [];
    expect(updates[updates.length - 1]?.[0]).toMatchObject({ primaryHomeValue: 234567 });

    await wrapper.get('#reverseMortgageInitialDrawdown').setValue('$100,000');
    await wrapper.get('#reverseMortgageInitialDrawdown').trigger('blur');
    const reverseMortgageUpdates = wrapper.emitted('update:modelValue') ?? [];
    expect(reverseMortgageUpdates[reverseMortgageUpdates.length - 1]?.[0]).toMatchObject({
      reverseMortgagePlan: expect.objectContaining({ initialDrawdown: 100000 })
    });

    expect(wrapper.text()).toContain('Reverse mortgage start age must be at least 60')
    expect(wrapper.text()).toContain('positive home value')
    expect(wrapper.text()).toContain('age-based LVR limit')
  });

  it('accepts HEAS fortnightly payments above the age limit used by age fields', async () => {
    const i18n = createI18n({
      legacy: false,
      locale: 'en-AU',
      fallbackLocale: 'en-AU',
      messages: { 'en-AU': enAU, 'ko-KR': koKR }
    });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/retirementplanner', component: { template: '<div />' } }]
    });
    await router.push('/retirementplanner');
    await router.isReady();
    const wrapper = mount(AssetsForm, {
      props: {
        currentAge: 67,
        deathAge: 90,
        modelValue: {
          propertyAssets: 0,
          primaryHomeValue: 900000,
          savings: 0,
          mortgageBalance: 0,
          superannuationBalance: 0,
          partnerSuperBalance: 0,
          krPensionBalance: 0,
          reverseMortgagePlan: {
            enabled: true,
            productType: 'heas',
            startAge: 67,
            initialDrawdown: 0,
            scheduledAnnualDrawdown: 0,
            drawdownGrowthRate: 0,
            annualInterestRate: 0.08,
            annualFee: 0,
            setupFee: 0,
            annualRepayment: 0,
            repaymentGrowthRate: 0,
            payOffExistingMortgage: false
          }
        }
      },
      global: { plugins: [i18n, router] }
    });

    await wrapper.get('#reverseMortgageGovernmentFortnightlyPayment').setValue('1200');
    await wrapper.get('#reverseMortgageGovernmentFortnightlyPayment').trigger('blur');

    const updates = wrapper.emitted('update:modelValue') ?? [];
    expect(updates[updates.length - 1]?.[0]).toMatchObject({
      reverseMortgagePlan: expect.objectContaining({
        productType: 'heas',
        governmentFortnightlyPayment: 1200
      })
    });
  });
});
