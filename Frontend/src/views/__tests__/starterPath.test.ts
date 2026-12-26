import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enAU from '../../locales/en-AU.json';
import { formStorageService } from '../../services/formStorageService';
import HomeView from '../HomeView.vue';

const seenKey = 'financialPlannerStarterGuideSeen';
// jsdom has no layout, so the scroll request is captured instead of performed.
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

enableAutoUnmount(afterEach);

async function openPlanner(path = '/retirementplanner') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/retirementplanner', component: { render: () => null } }]
  });
  const i18n = createI18n({ legacy: false, locale: 'en-AU', fallbackLocale: 'en-AU', messages: { 'en-AU': enAU } });
  await router.push(path);
  await router.isReady();
  // The real form drives the path. Only the projection display, which needs a canvas, is stubbed.
  return mount(HomeView, {
    attachTo: document.body,
    global: {
      plugins: [createPinia(), router, i18n],
      stubs: { NetWealthChart: true, SummaryCards: true, PlanComparison: true }
    }
  });
}

const activate = async (wrapper: VueWrapper, name: string) => {
  const button = wrapper.findAll('button').find(item => item.text() === name);
  expect(button, name).toBeDefined();
  await button!.trigger('click');
  await flushPromises();
};
const heading = (wrapper: VueWrapper) => wrapper.get('#starter-heading');
const focused = (wrapper: VueWrapper, selector: string) => document.activeElement === wrapper.get(selector).element;

// Types into an input and leaves it, which is when the form takes the value.
async function enter(wrapper: VueWrapper, id: string, value: string) {
  const field = wrapper.get(`#${id}`);
  await field.setValue(value);
  await field.trigger('blur');
  await flushPromises();
}

describe('three-input path on the planner', () => {
  beforeEach(() => {
    localStorage.clear();
    scrollIntoView.mockClear();
  });
  afterEach(() => {
    formStorageService.cancelAutoSave();
    vi.unstubAllGlobals();
  });

  it('offers one start action and opens only the age fields', async () => {
    const wrapper = await openPlanner();
    expect(heading(wrapper).text()).toBe('Start with three inputs');
    expect(wrapper.text()).not.toContain('See my first projection');
    expect(wrapper.get('.results-notice').text()).toContain('Estimate using default inputs');
    await activate(wrapper, 'Start guided setup');
    expect(focused(wrapper, '#starter-heading')).toBe(true);
    expect(heading(wrapper).text()).toContain('Step 1 of 3');
    expect(wrapper.get('#currentAge').isVisible()).toBe(true);
    expect(wrapper.get('#savings').isVisible()).toBe(false);
  });

  it('keeps the current step until both inputs are entered and valid', async () => {
    const wrapper = await openPlanner();
    await activate(wrapper, 'Start guided setup');
    await activate(wrapper, 'Continue');
    expect(focused(wrapper, '#currentAge')).toBe(true);
    await enter(wrapper, 'currentAge', '45');
    await enter(wrapper, 'retireAge', 'abc');
    await activate(wrapper, 'Continue');
    expect(heading(wrapper).text()).toContain('Step 1 of 3');
    expect(wrapper.get('#retireAge').attributes('aria-invalid')).toBe('true');
    expect(focused(wrapper, '#retireAge')).toBe(true);
    expect(wrapper.get('#starter-feedback').text()).toContain('fix any highlighted errors');
    await enter(wrapper, 'retireAge', '67');
    await activate(wrapper, 'Continue');
    expect(heading(wrapper).text()).toContain('Step 2 of 3');
    expect(wrapper.find('#starter-feedback').exists()).toBe(false);
  });

  it('holds a blocked projection, opens the relevant settings and resumes after correction', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    const wrapper = await openPlanner();
    await activate(wrapper, 'Start guided setup');
    await enter(wrapper, 'currentAge', '45');
    await enter(wrapper, 'retireAge', '67');
    await activate(wrapper, 'Continue');
    await enter(wrapper, 'savings', '120000');
    await enter(wrapper, 'superannuationBalance', '75000');
    await activate(wrapper, 'Continue');
    await activate(wrapper, 'Back');
    await enter(wrapper, 'savings', '130000');
    await activate(wrapper, 'Continue');
    await enter(wrapper, 'salary', '90000');
    await enter(wrapper, 'expenses', '42000');

    await activate(wrapper, 'Use full planner');
    await activate(wrapper, 'Advanced Options');
    await enter(wrapper, 'deathAge', '60');
    await activate(wrapper, 'Resume guided setup');
    await activate(wrapper, 'See my first projection');
    expect(wrapper.get('#starter-feedback').text()).toContain('Another field needs attention');
    expect(focused(wrapper, '.results-heading')).toBe(false);
    await activate(wrapper, 'Review other fields');
    expect(focused(wrapper, '#deathAge')).toBe(true);
    await enter(wrapper, 'deathAge', '90');
    await activate(wrapper, 'Resume guided setup');
    await activate(wrapper, 'See my first projection');
    expect(focused(wrapper, '.results-heading')).toBe(true);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
    expect(wrapper.find('.starter-guide').exists()).toBe(false);
    expect(wrapper.find('.results-notice').exists()).toBe(false);
  });

  it('keeps the usual results action for a returning visitor', async () => {
    localStorage.setItem(seenKey, '1');
    const wrapper = await openPlanner();
    expect(wrapper.find('.starter-guide').exists()).toBe(false);
    await wrapper.get('.form-intro .mobile-results').trigger('click');
    expect(focused(wrapper, '.results-heading')).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });
});
