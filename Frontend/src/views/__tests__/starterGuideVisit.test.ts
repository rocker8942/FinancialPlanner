import { enableAutoUnmount, flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enAU from '../../locales/en-AU.json';
import { setSecureItem } from '../../utils/encryption';
import AssetInputFormRefactored from '../../components/AssetInputFormRefactored.vue';
import HomeView from '../HomeView.vue';

const seenKey = 'financialPlannerStarterGuideSeen';
const legacyLink = '/retirementplanner?currentAge=45&retirementAge=65#enc:old-link';
const autosave = () => setSecureItem('financialPlannerData_au', { currentAge: 45 });

enableAutoUnmount(afterEach);

async function openPlanner(path = '/retirementplanner') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/retirementplanner', component: { render: () => null } }]
  });
  const i18n = createI18n({ legacy: false, locale: 'en-AU', fallbackLocale: 'en-AU', messages: { 'en-AU': enAU } });
  await router.push(path);
  await router.isReady();
  return shallowMount(HomeView, { global: { plugins: [createPinia(), router, i18n] } });
}

const guide = (wrapper: VueWrapper) => wrapper.find('.starter-guide').exists();
const resultsButton = (wrapper: VueWrapper) => wrapper.find('.mobile-results');

describe('starter guide on the planner', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('shows the guide on a first ordinary visit and records that visit', async () => {
    const wrapper = await openPlanner();
    expect(guide(wrapper)).toBe(true);
    expect(wrapper.find('#starter-heading').text()).toBe('Start with three inputs');
    expect(localStorage.getItem(seenKey)).toBe('1');
  });

  it('hides the guide on later visits even when nothing was ever entered', async () => {
    localStorage.setItem(seenKey, '1');
    const wrapper = await openPlanner();
    expect(guide(wrapper)).toBe(false);
    expect(resultsButton(wrapper).exists()).toBe(true);
  });

  it('hides the guide from a browser that already holds a plan', async () => {
    autosave();
    const wrapper = await openPlanner();
    expect(guide(wrapper)).toBe(false);
    expect(localStorage.getItem(seenKey)).toBe('1');
  });

  it('keeps the guide for the rest of the first visit when a plan autosaves', async () => {
    const wrapper = await openPlanner();
    autosave();
    await flushPromises();
    expect(guide(wrapper)).toBe(true);
  });

  it('hides the guide after a cached return and keeps the mobile results button', async () => {
    const wrapper = await openPlanner();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    await flushPromises();
    expect(guide(wrapper)).toBe(true);

    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await flushPromises();
    expect(guide(wrapper)).toBe(false);
    expect(resultsButton(wrapper).exists()).toBe(true);
  });

  it('treats a legacy plan link as an ordinary first visit', async () => {
    const wrapper = await openPlanner(legacyLink);
    expect(guide(wrapper)).toBe(true);
    expect(resultsButton(wrapper).exists()).toBe(true);
    expect(localStorage.getItem(seenKey)).toBe('1');
    wrapper.unmount();
    expect(guide(await openPlanner())).toBe(false);
  });

  it('keeps the guide open after legacy query and fragment changes', async () => {
    const wrapper = await openPlanner();
    await wrapper.vm.$router.push(legacyLink);
    expect(guide(wrapper)).toBe(true);
  });

  it('skips the guide without failing when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Storage is denied', 'SecurityError'); });
    const wrapper = await openPlanner();
    expect(guide(wrapper)).toBe(false);
    expect(wrapper.findComponent(AssetInputFormRefactored).exists()).toBe(true);
  });
});
