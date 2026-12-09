import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setSecureItem } from '../encryption';
import { claimStarterGuideVisit, starterStepFields, starterStepProgress } from '../starterGuide';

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

describe('starter path progress', () => {
  const none = new Set<string>();
  const nothing = { ages: false, balances: false, income: false };

  it('names the inputs of each step, with the Korean pension balance in place of super', () => {
    expect(starterStepFields('ages', 'au')).toEqual(['currentAge', 'retireAge']);
    expect(starterStepFields('balances', 'au')).toEqual(['savings', 'superannuationBalance']);
    expect(starterStepFields('income', 'au')).toEqual(['salary', 'expenses']);
    expect(starterStepFields('balances', 'kr')).toEqual(['savings', 'krPensionBalance']);
  });

  it('reports no progress for a form that nobody has entered', () => {
    expect(starterStepProgress(none, none, 'au')).toEqual(nothing);
  });

  it('finishes a step only once each of its inputs was entered', () => {
    const entered = new Set(['currentAge']);
    expect(starterStepProgress(entered, none, 'au')).toEqual(nothing);
    entered.add('retireAge');
    expect(starterStepProgress(entered, none, 'au')).toEqual({ ...nothing, ages: true });
  });

  it('holds a step back while one of its inputs is incomplete or invalid', () => {
    const entered = new Set(['currentAge', 'retireAge', 'savings', 'superannuationBalance', 'salary']);
    expect(starterStepProgress(entered, none, 'au')).toEqual({ ...nothing, ages: true, balances: true });
    entered.add('expenses');
    expect(starterStepProgress(entered, none, 'au')).toEqual({ ages: true, balances: true, income: true });
    expect(starterStepProgress(entered, new Set(['salary']), 'au')).toEqual({ ...nothing, ages: true, balances: true });
    expect(starterStepProgress(entered, new Set(['currentAge']), 'au').ages).toBe(false);
  });

  it('does not count super towards the Korean balances step', () => {
    const entered = new Set(['savings', 'superannuationBalance']);
    expect(starterStepProgress(entered, none, 'kr').balances).toBe(false);
    entered.add('krPensionBalance');
    expect(starterStepProgress(entered, none, 'kr').balances).toBe(true);
  });
});
