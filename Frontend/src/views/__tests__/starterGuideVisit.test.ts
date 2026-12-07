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
const preview = '/retirementplanner?currentAge=45&retirementAge=65';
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
const leavePreview = async (wrapper: VueWrapper) => {
  wrapper.findComponent(AssetInputFormRefactored).vm.$emit('close-preview');
  await flushPromises();
};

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

  it('preserves an unclaimed first visit when a shared-plan preview is restored', async () => {
    const wrapper = await openPlanner(preview);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await flushPromises();
    expect(guide(wrapper)).toBe(false);
    expect(localStorage.getItem(seenKey)).toBeNull();

    await leavePreview(wrapper);
    expect(guide(wrapper)).toBe(true);
    expect(localStorage.getItem(seenKey)).toBe('1');
  });

  it('does not show the guide or spend the first visit on a shared-plan preview', async () => {
    const wrapper = await openPlanner(preview);
    expect(guide(wrapper)).toBe(false);
    expect(resultsButton(wrapper).exists()).toBe(true);
    expect(localStorage.getItem(seenKey)).toBeNull();
  });

  it('shows the guide once a newcomer leaves a shared-plan preview, and not on a later visit', async () => {
    const wrapper = await openPlanner(preview);
    await leavePreview(wrapper);
    expect(guide(wrapper)).toBe(true);
    expect(localStorage.getItem(seenKey)).toBe('1');
    wrapper.unmount();
    expect(guide(await openPlanner())).toBe(false);
  });

  it('hides the guide during a preview opened in the first visit and restores it afterwards', async () => {
    const wrapper = await openPlanner();
    await wrapper.vm.$router.push(preview);
    await flushPromises();
    expect(guide(wrapper)).toBe(false);
    await leavePreview(wrapper);
    expect(guide(wrapper)).toBe(true);
  });

  it('skips the guide without failing when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Storage is denied', 'SecurityError'); });
    const wrapper = await openPlanner();
    expect(guide(wrapper)).toBe(false);
    expect(wrapper.findComponent(AssetInputFormRefactored).exists()).toBe(true);
  });
});
