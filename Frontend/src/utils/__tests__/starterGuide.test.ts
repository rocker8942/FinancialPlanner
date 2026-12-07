import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setSecureItem } from '../encryption';
import { claimStarterGuideVisit } from '../starterGuide';

const seenKey = 'financialPlannerStarterGuideSeen';
const savedPlan = (region: string) => setSecureItem(`financialPlannerData_${region}`, { currentAge: 46 });

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: vi.fn((key: string) => entries.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { entries.set(key, value); })
  };
}

describe('starter guide visit', () => {
  beforeEach(() => localStorage.clear());

  it('shows the guide once and records the visit without writing a plan', () => {
    expect(localStorage.getItem(seenKey)).toBeNull();
    expect(claimStarterGuideVisit()).toBe(true);
    expect(localStorage.getItem(seenKey)).toBe('1');
    expect(localStorage.getItem('financialPlannerData_au')).toBeNull();
    expect(claimStarterGuideVisit()).toBe(false);
  });

  it.each(['au', 'kr'])('hides the guide from a browser that already holds an %s plan', region => {
    savedPlan(region);
    expect(claimStarterGuideVisit()).toBe(false);
    expect(localStorage.getItem(seenKey)).toBe('1');
  });

  it('does not show the guide again once a plan autosaves after the first visit', () => {
    expect(claimStarterGuideVisit()).toBe(true);
    savedPlan('au');
    localStorage.removeItem(seenKey);
    // A plan saved during the first visit still marks the browser as returning.
    expect(claimStarterGuideVisit()).toBe(false);
  });

  it('never throws or shows the guide when storage cannot be read', () => {
    const storage = memoryStorage();
    storage.getItem.mockImplementation(() => { throw new DOMException('Storage is denied', 'SecurityError'); });
    expect(claimStarterGuideVisit(storage)).toBe(false);
  });

  it('does not show the guide when the visit cannot be recorded', () => {
    const storage = memoryStorage();
    storage.setItem.mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); });
    expect(claimStarterGuideVisit(storage)).toBe(false);
    expect(storage.entries.size).toBe(0);
  });
});
