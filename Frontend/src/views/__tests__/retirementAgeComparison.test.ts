import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enAU from '../../locales/en-AU.json';
import HomeView from '../HomeView.vue';
import AssetInputFormRefactored from '../../components/AssetInputFormRefactored.vue';
import { formStorageService } from '../../services/formStorageService';
import { compareRetirementAges } from '../../utils/calculations/financialPlanOrchestrator';
import { formatCurrency } from '../../utils/formatters';
import type { FinancialProfile } from '../../utils/financialPlan';

enableAutoUnmount(afterEach);

// The chart needs a canvas. Only the wiring into the page is of interest, so the cards render nothing.
const summaryStub = { render: () => null };

async function openPlanner(path = '/retirementplanner') {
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
    global: { plugins: [createPinia(), router, i18n], stubs: { NetWealthChart: true, SummaryCards: summaryStub } }
  });
}

// Same reference household as the projection and component tests.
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

async function publish(wrapper: VueWrapper, plan: FinancialProfile, blocked = false) {
  const form = wrapper.findComponent(AssetInputFormRefactored);
  form.vm.$emit('update', plan);
  form.vm.$emit('status', { source: 'edited', blocked });
  await flushPromises();
}

const toggle = (wrapper: VueWrapper) => wrapper.get('.retirement-comparison .comparison-toggle');
const cells = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll('.retirement-comparison tbody tr')
    .filter(row => row.find('th').exists() && row.get('th').text() === label)[0].findAll('td').map(td => td.text());

describe('Retire at 62 or 65 on the planner', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('places the entry point directly after Compare plans, collapsed, next to the projection', async () => {
    const wrapper = await openPlanner();
    const order = wrapper.findAll('.dashboard-center > *').map(node => node.element.className);
    const compareAt = order.findIndex(name => String(name).includes('plan-comparison'));
    const retirementAt = order.findIndex(name => String(name).includes('retirement-comparison'));
    expect(compareAt).toBeGreaterThanOrEqual(0);
    expect(retirementAt).toBe(compareAt + 1);
    expect(toggle(wrapper).text()).toBe('Retire at 62 or 65?');
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('.retirement-comparison table').exists()).toBe(false);
  });

  it('projects the published household at both ages once opened, and follows later edits', async () => {
    const wrapper = await openPlanner();
    await publish(wrapper, household);
    expect(wrapper.find('.retirement-comparison table').exists()).toBe(false);

    await toggle(wrapper).trigger('click');
    const expected = compareRetirementAges(household).stressTests[0].outcomes
      .map(outcome => formatCurrency(outcome.mortgageDebtAtRetirementToday ?? 0, 'au'));
    expect(cells(wrapper, 'Mortgage owing at retirement')).toEqual(expected);
    expect(cells(wrapper, 'First cash shortfall')[0]).toMatch(/^Age 82 \(\d{4}\)$/);

    // A later edit, such as a smaller mortgage, reaches the open comparison without reopening it.
    await publish(wrapper, { ...household, mortgageBalance: 100_000 });
    expect(cells(wrapper, 'Mortgage owing at retirement')).toEqual(['Paid off', 'Paid off']);
  });

  it('leaves the published plan, the form and saved storage untouched', async () => {
    const wrapper = await openPlanner();
    const autosave = vi.spyOn(formStorageService, 'autoSave');
    const save = vi.spyOn(formStorageService, 'saveToStorage');
    await publish(wrapper, household);
    const storageBefore = JSON.stringify(localStorage);
    const profileBefore = JSON.stringify(household);

    await toggle(wrapper).trigger('click');
    await flushPromises();

    expect(JSON.stringify(household)).toBe(profileBefore);
    expect(household.retireAge).toBe(65);
    expect(JSON.stringify(localStorage)).toBe(storageBefore);
    expect(autosave).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    // The form still holds the entered retirement age, so the main projection is unchanged too.
    const form = wrapper.findComponent(AssetInputFormRefactored);
    const updates = form.emitted('update') as [[FinancialProfile]];
    expect(updates[updates.length - 1][0]).toMatchObject({ currentAge: 45, retireAge: 65 });
    expect((wrapper.get('#retireAge').element as HTMLInputElement).value).toBe('65');
  });

  it('marks the comparison as the last valid plan while an input is blocked', async () => {
    const wrapper = await openPlanner();
    await publish(wrapper, household);
    await toggle(wrapper).trigger('click');
    expect(wrapper.find('.retirement-comparison .comparison-notice[role="status"]').exists()).toBe(false);

    await publish(wrapper, household, true);
    expect(wrapper.get('.retirement-comparison .comparison-notice[role="status"]').text())
      .toBe('Finish the highlighted inputs. This comparison uses your last valid plan.');
    expect(cells(wrapper, 'First cash shortfall')[0]).toMatch(/^Age 82 \(\d{4}\)$/);
  });

  it('withdraws the entry point for a household already older than both ages', async () => {
    const wrapper = await openPlanner();
    await publish(wrapper, household);
    expect(wrapper.find('.retirement-comparison').exists()).toBe(true);

    await publish(wrapper, { ...household, currentAge: 66, partnerAge: 66, retireAge: 67 });
    expect(wrapper.find('.retirement-comparison').exists()).toBe(false);
  });
});

