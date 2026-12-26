import { formStorageService } from '../services/formStorageService';

// Browser-wide marker, kept apart from the per-region plan keys that autosave writes.
const seenKey = 'financialPlannerStarterGuideSeen';
const regions = ['au', 'kr'] as const;

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Claims the first ordinary planner visit in this browser.
 * Returns true only when the starter guide should be shown now and its seen marker was recorded.
 */
export function claimStarterGuideVisit(storage: MarkerStorage = window.localStorage): boolean {
  try {
    if (storage.getItem(seenKey) !== null) return false;
    // A browser that already holds a plan for either region belongs to a returning user.
    const newcomer = !regions.some(region => formStorageService.readSavedDraft(region).exists);
    storage.setItem(seenKey, '1');
    return newcomer;
  } catch {
    // Without storage the marker cannot be recorded, so the guide is skipped rather than repeated.
    return false;
  }
}

export type StarterStep = 'ages' | 'balances' | 'income';
export const starterSteps: readonly StarterStep[] = ['ages', 'balances', 'income'];
export type StarterProgress = Record<StarterStep, boolean>;

/** Planner input ids that make up a starter step. Korea collects a pension balance in place of super. */
export function starterStepFields(step: StarterStep, locale: string): readonly string[] {
  switch (step) {
    case 'ages': return ['currentAge', 'retireAge'];
    case 'balances': return ['savings', locale === 'kr' ? 'krPensionBalance' : 'superannuationBalance'];
    default: return ['salary', 'expenses'];
  }
}

/**
 * Reports which starter steps the visitor has finished.
 * A step counts only when the visitor entered each of its fields during this visit and none is invalid now,
 * so a form that still holds defaults or restored values, or that holds a mistake, never finishes the path.
 */
export function starterStepProgress(entered: ReadonlySet<string>, invalid: ReadonlySet<string>, locale: string): StarterProgress {
  const done = (step: StarterStep) =>
    starterStepFields(step, locale).every(field => entered.has(field) && !invalid.has(field));
  return { ages: done('ages'), balances: done('balances'), income: done('income') };
}
