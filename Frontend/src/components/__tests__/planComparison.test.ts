import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, describe, expect, it } from 'vitest';
import enAU from '../../locales/en-AU.json';
import koKR from '../../locales/ko-KR.json';
import type { FinancialProfile, YearlyWealth } from '../../utils/models/FinancialTypes';
import PlanComparison from '../PlanComparison.vue';

enableAutoUnmount(afterEach);

const profile: FinancialProfile = {
  propertyAssets: 0, savings: 120000, mortgageBalance: 0, superannuationBalance: 75000,
  mortgageRate: 0.06, superannuationRate: 0.075, savingsGrowthRate: 0.05, propertyGrowthRate: 0.03,
  propertyRentalYield: 0.04, cpiGrowthRate: 0.025,
  salary: 90000, partnerSalary: 0, expenses: 42000,
  currentAge: 45, retireAge: 65, deathAge: 90, partnerAge: 0, partnerRetireAge: 0,
  relationshipStatus: 'single', isHomeowner: false
};
// Only the rows the comparison reads matter here.
const projection = [
  { age: 65, inflationAdjustedWealth: 650000, fundingShortfall: 0 },
  { age: 67, inflationAdjustedWealth: 670000 }
] as unknown as YearlyWealth[];

async function openComparison(path = '/retirementplanner', locale: 'en-AU' | 'ko-KR' = 'en-AU') {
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
  return mount(PlanComparison, {
    props: { profile, projection, blocked: false },
    global: { plugins: [createPinia(), router, i18n] }
  });
}

const toggle = (wrapper: VueWrapper) => wrapper.get('.comparison-toggle');
const button = (wrapper: VueWrapper, name: string) => wrapper.findAll('button').find(b => b.text() === name);
const wealthRow = (wrapper: VueWrapper) => wrapper.findAll('tbody tr').find(row => row.text().startsWith('Total net wealth'));
// jsdom caches computed styles, so read the inline display that v-show sets. Chromium covers real visibility.
const panelHidden = (wrapper: VueWrapper) => (wrapper.get('#comparison-details').element as HTMLElement).style.display === 'none';

describe('Compare plans disclosure', () => {
  it('starts collapsed on a fresh load and reports the collapsed state', async () => {
    const wrapper = await openComparison();
    expect(wrapper.get('#comparison-heading').text()).toBe('Compare plans');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
    expect(wrapper.find(`#${toggle(wrapper).attributes('aria-controls')}`).exists()).toBe(true);
    expect(panelHidden(wrapper)).toBe(true);
    // The panel stays mounted while hidden, so pinning and results are only a disclosure away.
    expect(button(wrapper, 'Pin baseline')).toBeDefined();
    expect(wrapper.find('table').exists()).toBe(true);
  });

  it('reveals the baseline action and the results only while the control is expanded', async () => {
    const wrapper = await openComparison();
    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('true');
    expect(panelHidden(wrapper)).toBe(false);
    expect(button(wrapper, 'Pin baseline')).toBeDefined();
    expect(button(wrapper, 'Clear baseline')).toBeUndefined();

    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
    expect(panelHidden(wrapper)).toBe(true);
  });

  it('keeps a pinned baseline and checkpoint when the panel is collapsed and reopened', async () => {
    const wrapper = await openComparison();
    await toggle(wrapper).trigger('click');
    await button(wrapper, 'Pin baseline')!.trigger('click');
    await wrapper.get('select').setValue('67');
    expect(wealthRow(wrapper)?.text()).toBe('Total net wealth at age 67$670,000$670,000');

    await toggle(wrapper).trigger('click');
    expect(panelHidden(wrapper)).toBe(true);
    expect(toggle(wrapper).text()).toBe('Compare plansBaseline pinned');

    await toggle(wrapper).trigger('click');
    expect(panelHidden(wrapper)).toBe(false);
    expect(button(wrapper, 'Clear baseline')).toBeDefined();
    expect(button(wrapper, 'Pin baseline')).toBeUndefined();
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('67');
    expect(wealthRow(wrapper)?.findAll('td')).toHaveLength(2);
    expect(wealthRow(wrapper)?.text()).toBe('Total net wealth at age 67$670,000$670,000');
  });

  it('clears the open state and the baseline for the next load', async () => {
    const wrapper = await openComparison();
    await toggle(wrapper).trigger('click');
    await button(wrapper, 'Pin baseline')!.trigger('click');
    expect(toggle(wrapper).text()).toBe('Compare plansBaseline pinned');
    wrapper.unmount();

    const reloaded = await openComparison();
    expect(toggle(reloaded).attributes('aria-expanded')).toBe('false');
    expect(toggle(reloaded).text()).toBe('Compare plans');
    expect(button(reloaded, 'Clear baseline')).toBeUndefined();
    expect(panelHidden(reloaded)).toBe(true);
  });

  it('uses the Korean title and labels for the collapsed control on the Korean route', async () => {
    const wrapper = await openComparison('/kr/retirementplanner', 'ko-KR');
    expect(toggle(wrapper).text()).toBe('계획 비교');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
    expect(panelHidden(wrapper)).toBe(true);

    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('true');
    expect(panelHidden(wrapper)).toBe(false);
    expect(button(wrapper, '기준 계획 고정')).toBeDefined();

    await button(wrapper, '기준 계획 고정')!.trigger('click');
    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).text()).toBe('계획 비교기준 계획 고정됨');
    expect(button(wrapper, '기준 계획 해제')).toBeDefined();
  });
});
