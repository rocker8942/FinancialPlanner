import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enAU from '../../locales/en-AU.json';
import { formStorageService } from '../../services/formStorageService';
import { setSecureItem } from '../../utils/encryption';
import type { StarterStep } from '../../utils/starterGuide';
import AssetInputFormRefactored from '../AssetInputFormRefactored.vue';

// jsdom has no layout, so the scroll request is captured instead of performed.
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

enableAutoUnmount(afterEach);

async function openForm(path = '/au/retirementplanner') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:locale(au|kr)/retirementplanner', component: { render: () => null } }]
  });
  const i18n = createI18n({ legacy: false, locale: 'en-AU', fallbackLocale: 'en-AU', messages: { 'en-AU': enAU } });
  await router.push(path);
  await router.isReady();
  return mount(AssetInputFormRefactored, {
    attachTo: document.body,
    props: { spendableIncome: 0 },
    global: { plugins: [createPinia(), router, i18n] }
  });
}

type Progress = { steps: { ages: boolean; balances: boolean; income: boolean }; complete: boolean };
const emittedProgress = (wrapper: VueWrapper) => wrapper.emitted('starter-progress')!;
const progress = (wrapper: VueWrapper) => {
  const events = emittedProgress(wrapper);
  return events[events.length - 1][0] as Progress;
};
const exposed = (wrapper: VueWrapper) =>
  wrapper.vm as unknown as { focusStarterInput: (step: StarterStep) => void; focusFirstPlannerError: () => Promise<boolean> };
const sectionOpen = (wrapper: VueWrapper, title: string) =>
  wrapper.findAll('button.form-section-header').find(button => button.text() === title)!.attributes('aria-expanded');

// Types into an input and leaves it, which is when the form takes the value.
async function enter(wrapper: VueWrapper, id: string, value: string) {
  const field = wrapper.get(`#${id}`);
  await field.setValue(value);
  await field.trigger('blur');
  await flushPromises();
}

const sixInputs: [string, string][] = [
  ['currentAge', '45'], ['retireAge', '67'], ['savings', '120000'],
  ['superannuationBalance', '75000'], ['salary', '90000'], ['expenses', '42000']
];

describe('starter path reported by the planner form', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    formStorageService.clearStorage('au');
    formStorageService.clearStorage('kr');
  });

  it('reports nothing finished while the form still holds its defaults', async () => {
    const wrapper = await openForm();
    expect(progress(wrapper)).toEqual({ steps: { ages: false, balances: false, income: false }, complete: false });
  });

  it('finishes each step only after both of its inputs were entered', async () => {
    const wrapper = await openForm();
    await enter(wrapper, 'currentAge', '45');
    expect(progress(wrapper).steps).toEqual({ ages: false, balances: false, income: false });
    await enter(wrapper, 'retireAge', '67');
    expect(progress(wrapper).steps).toEqual({ ages: true, balances: false, income: false });
    await enter(wrapper, 'savings', '120000');
    expect(progress(wrapper).steps.balances).toBe(false);
    await enter(wrapper, 'superannuationBalance', '75000');
    expect(progress(wrapper).steps).toEqual({ ages: true, balances: true, income: false });
  });

  it('never completes from partial, unfinished or invalid input', async () => {
    const wrapper = await openForm();
    for (const [id, value] of sixInputs) await enter(wrapper, id, value);
    expect(progress(wrapper)).toEqual({ steps: { ages: true, balances: true, income: true }, complete: true });

    // An input that is still being typed is not a result.
    await wrapper.get('#salary').setValue('90k');
    expect(progress(wrapper).complete).toBe(false);

    // Neither is a value the validation rejects.
    await wrapper.get('#salary').trigger('blur');
    await flushPromises();
    expect(progress(wrapper)).toEqual({ steps: { ages: true, balances: true, income: false }, complete: false });
    await enter(wrapper, 'salary', '90000');
    expect(progress(wrapper).complete).toBe(true);
    await enter(wrapper, 'retireAge', '40');
    expect(progress(wrapper)).toEqual({ steps: { ages: false, balances: true, income: true }, complete: false });
  });

  it('holds the first projection back while any other input blocks the plan', async () => {
    const wrapper = await openForm();
    for (const [id, value] of sixInputs) await enter(wrapper, id, value);
    expect(progress(wrapper).complete).toBe(true);
    await enter(wrapper, 'mortgageBalance', '-5');
    expect(progress(wrapper)).toEqual({ steps: { ages: true, balances: true, income: true }, complete: false });
    await enter(wrapper, 'mortgageBalance', '0');
    expect(progress(wrapper).complete).toBe(true);
  });

  it('forgets entered inputs when switching to a saved plan for another locale', async () => {
    setSecureItem('financialPlannerData_kr', { currentAge: 52 });
    const wrapper = await openForm();
    for (const [id, value] of sixInputs) await enter(wrapper, id, value);
    await wrapper.vm.$router.push('/kr/retirementplanner');
    await flushPromises();
    expect((wrapper.get('#currentAge').element as HTMLInputElement).value).toBe('52');
    expect(progress(wrapper).steps).toEqual({ ages: false, balances: false, income: false });
  });

  it('reports a failed encrypted save and retains the edit when switching locales', async () => {
    vi.useFakeTimers();
    setSecureItem('financialPlannerData_au', { currentAge: 40 });
    const wrapper = await openForm();
    const original = localStorage.getItem('financialPlannerData_au');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await enter(wrapper, 'currentAge', '45');
    expect(wrapper.get('.privacy-notice').text()).toContain('Saving your changes');
    await vi.advanceTimersByTimeAsync(500);
    expect(wrapper.get('.privacy-notice').attributes('role')).toBe('alert');
    expect(wrapper.get('.privacy-notice').text()).toContain('could not be saved');
    expect(localStorage.getItem('financialPlannerData_au')).toBe(original);

    await wrapper.vm.$router.push('/kr/retirementplanner');
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    await wrapper.vm.$router.push('/au/retirementplanner');
    expect((wrapper.get('#currentAge').element as HTMLInputElement).value).toBe('45');
    expect(wrapper.get('.privacy-notice').attributes('role')).toBe('alert');
  });

  it('counts the pension balance, not super, towards the Korean balances step', async () => {
    const wrapper = await openForm('/kr/retirementplanner');
    expect(wrapper.find('#krPensionBalance').exists()).toBe(true);
    await enter(wrapper, 'savings', '120000');
    await enter(wrapper, 'krPensionBalance', '75000');
    expect(progress(wrapper).steps.balances).toBe(true);
  });

  it('shows only the active starter pair and focuses the first missing input', async () => {
    const wrapper = await openForm();
    await wrapper.setProps({ starterStep: 'balances' });
    expect(wrapper.get('#currentAge').isVisible()).toBe(false);
    expect(wrapper.get('#propertyAssets').isVisible()).toBe(false);
    expect(wrapper.get('#savings').isVisible()).toBe(true);
    expect(wrapper.get('#superannuationBalance').isVisible()).toBe(true);
    await enter(wrapper, 'savings', '120000');
    exposed(wrapper).focusStarterInput('balances');
    expect(document.activeElement).toBe(wrapper.get('#superannuationBalance').element);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest', behavior: 'smooth' });
  });

  it('opens the full planner section for an otherwise hidden validation error', async () => {
    const wrapper = await openForm();
    await enter(wrapper, 'deathAge', '60');
    expect(sectionOpen(wrapper, 'Advanced Options')).toBe('false');
    await exposed(wrapper).focusFirstPlannerError();
    expect(sectionOpen(wrapper, 'Advanced Options')).toBe('true');
    expect(document.activeElement).toBe(wrapper.get('#deathAge').element);
  });
});
