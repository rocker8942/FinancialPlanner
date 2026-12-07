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
