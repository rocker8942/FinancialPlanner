import { shallowReactive } from 'vue';
import { setSecureItem, getSecureItem, isPlaintextItem } from '../utils/encryption';
import type { FinancialProfile } from '../utils/financialPlan';
import type { LifeEvent, HousePurchasePlan, ReverseMortgagePlan } from '../utils/models/FinancialTypes';

// Storage keys
const getStorageKey = (locale: string) => `financialPlannerData_${locale}`;
const AUTO_SAVE_DEBOUNCE_MS = 500;

const withNormalizedReverseMortgagePlan = (data: StoredFinancialData): StoredFinancialData => ({
  ...data,
  reverseMortgagePlan: normalizeReverseMortgagePlan(data.reverseMortgagePlan)
});

export const getDefaultReverseMortgagePlan = (): ReverseMortgagePlan => ({
  enabled: false,
  startAge: 67,
  initialDrawdown: 0,
  scheduledAnnualDrawdown: 0,
  drawdownGrowthRate: 0,
  annualInterestRate: 0.08,
  annualFee: 0,
  setupFee: 0,
  annualRepayment: 0,
  repaymentGrowthRate: 0,
  payOffExistingMortgage: false
});

const finiteNumberOrDefault = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const normalizeReverseMortgagePlan = (value: unknown): ReverseMortgagePlan => {
  const input = value && typeof value === 'object' ? value as Partial<ReverseMortgagePlan> : {};
  const defaults = getDefaultReverseMortgagePlan();

  const normalized: ReverseMortgagePlan = {
    enabled: input.enabled === true,
    startAge: finiteNumberOrDefault(input.startAge, defaults.startAge),
    initialDrawdown: finiteNumberOrDefault(input.initialDrawdown, defaults.initialDrawdown),
    scheduledAnnualDrawdown: finiteNumberOrDefault(input.scheduledAnnualDrawdown, defaults.scheduledAnnualDrawdown),
    drawdownGrowthRate: finiteNumberOrDefault(input.drawdownGrowthRate, defaults.drawdownGrowthRate),
    annualInterestRate: finiteNumberOrDefault(input.annualInterestRate, defaults.annualInterestRate),
    annualFee: finiteNumberOrDefault(input.annualFee, defaults.annualFee),
    setupFee: finiteNumberOrDefault(input.setupFee, defaults.setupFee),
    annualRepayment: finiteNumberOrDefault(input.annualRepayment, defaults.annualRepayment),
    repaymentGrowthRate: finiteNumberOrDefault(input.repaymentGrowthRate, defaults.repaymentGrowthRate),
    payOffExistingMortgage: input.payOffExistingMortgage === true
  };

  if (input.productType === 'heas') {
    return {
      ...normalized,
      productType: 'heas',
      governmentFortnightlyPayment: finiteNumberOrDefault(input.governmentFortnightlyPayment, 0),
      governmentAdvancePayment: finiteNumberOrDefault(input.governmentAdvancePayment, 0),
      governmentMaximumLoan: finiteNumberOrDefault(input.governmentMaximumLoan, 0)
    };
  }

  return normalized;
};

// Storage interface matching the current form structure
export interface StoredFinancialData {
  propertyAssets: number;
  primaryHomeValue?: number;
  savings: number;
  mortgageBalance: number;
  mortgageRate: number;
  superannuationBalance: number;
  partnerSuperBalance?: number;
  superannuationRate: number;
  salary: number;
  partnerSalary: number;
  expenses: number;
  currentAge: number;
  retireAge: number;
  deathAge: number;
  savingsGrowthRate: number;
  propertyGrowthRate: number;
  propertyRentalYield: number;
  cpiGrowthRate: number;
  pensionAmount: number;
  pensionStartAge: number;
  partnerPensionAmount: number;
  partnerPensionStartAge: number;
  partnerAge: number;
  partnerRetireAge: number;
  relationshipStatus: 'single' | 'couple';
  isHomeowner: boolean;
  zeroNetWorthAtDeath?: boolean;
  lifeEvents?: LifeEvent[];
  housePurchasePlan?: HousePurchasePlan;
  reverseMortgagePlan?: ReverseMortgagePlan;
  krPensionBalance?: number;
  userNpsContributionYears?: number;
  partnerNpsContributionYears?: number;
}

export class FormStorageService {
  private readonly pendingSaves = shallowReactive(new Map<string, {
    data: StoredFinancialData;
    timeout: number;
  }>());
  // Plans whose save failed, kept in memory for this session only.
  private readonly sessionOnlyData = shallowReactive(new Map<string, StoredFinancialData>());

  getSaveStatus(locale = 'au'): 'saving' | 'failed' | 'idle' {
    if (this.pendingSaves.has(locale)) return 'saving';
    return this.sessionOnlyData.has(locale) ? 'failed' : 'idle';
  }
  
  /**
   * Save form data to encrypted local storage
   * @returns False when the data could not be stored: it is then kept in memory for this session only, and never written as plaintext
   */
  saveToStorage(data: StoredFinancialData, locale = 'au'): boolean {
    this.cancelPendingSave(locale);
    try {
      if (setSecureItem(getStorageKey(locale), data)) {
        this.sessionOnlyData.delete(locale);
        return true;
      }
    } catch (error) {
      console.error('Failed to save to localStorage:', error);
    }

    this.sessionOnlyData.set(locale, data);
    return false;
  }

  /**
   * Load the latest draft, including edits awaiting a save or kept in memory after a failure.
   */
  loadFromStorage(locale = 'au'): StoredFinancialData | null {
    const { data } = this.readLatestDraft(locale);
    return data ? withNormalizedReverseMortgagePlan(data) : null;
  }

  /** Distinguish a missing draft from one the planner cannot restore. */
  readSavedDraft(locale = 'au'): { exists: boolean; data: unknown } {
    return this.readLatestDraft(locale);
  }

  private readLatestDraft(locale: string): { exists: boolean; data: StoredFinancialData | null } {
    const fromSession = this.pendingSaves.get(locale)?.data ?? this.sessionOnlyData.get(locale);
    if (fromSession) {
      return { exists: true, data: fromSession };
    }

    try {
      const key = getStorageKey(locale);
      if (localStorage.getItem(key) === null) {
        return { exists: false, data: null };
      }
      const data = getSecureItem<StoredFinancialData>(key);

      // An earlier version stored the plan as plaintext. Save it encrypted now, when encryption works.
      if (data && isPlaintextItem(key)) {
        this.saveToStorage(data, locale);
      }
      return { exists: true, data };
    } catch (error) {
      console.warn('Failed to load from localStorage:', error);
      return { exists: true, data: null };
    }
  }

  /**
   * Auto-save with debouncing to prevent excessive writes
   */
  autoSave(data: StoredFinancialData, locale = 'au'): void {
    this.cancelPendingSave(locale);
    const timeout = window.setTimeout(() => this.saveToStorage(data, locale), AUTO_SAVE_DEBOUNCE_MS);
    this.pendingSaves.set(locale, { data, timeout });
  }
  
  /**
   * Convert form fields to storage format
   */
  fieldsToStorageData(fields: Record<string, any>): StoredFinancialData {
    return {
      propertyAssets: fields.propertyAssets || 0,
      primaryHomeValue: fields.primaryHomeValue || 0,
      savings: fields.savings || 0,
      mortgageBalance: fields.mortgageBalance || 0,
      mortgageRate: fields.mortgageRate || 0.06,
      superannuationBalance: fields.superannuationBalance || 0,
      partnerSuperBalance: fields.partnerSuperBalance || 0,
      superannuationRate: fields.superannuationRate || 0.07,
      salary: fields.salary || 0,
      partnerSalary: fields.partnerSalary || 0,
      expenses: fields.expenses || 0,
      currentAge: fields.currentAge || 30,
      retireAge: fields.retireAge || 65,
      deathAge: fields.deathAge || 90,
      savingsGrowthRate: fields.savingsGrowthRate || 0.025,
      propertyGrowthRate: fields.propertyGrowthRate || 0.03,
      propertyRentalYield: fields.propertyRentalYield || 0.033,
      cpiGrowthRate: fields.cpiGrowthRate || 0.03,
      pensionAmount: fields.pensionAmount || 0,
      pensionStartAge: fields.pensionStartAge || 67,
      partnerPensionAmount: fields.partnerPensionAmount || 0,
      partnerPensionStartAge: fields.partnerPensionStartAge || 67,
      partnerAge: fields.partnerAge || 30,
      partnerRetireAge: fields.partnerRetireAge || 65,
      relationshipStatus: fields.relationshipStatus || 'single',
      isHomeowner: fields.isHomeowner || false,
      lifeEvents: fields.lifeEvents || [],
      userNpsContributionYears: fields.userNpsContributionYears,
      partnerNpsContributionYears: fields.partnerNpsContributionYears,
      reverseMortgagePlan: normalizeReverseMortgagePlan(fields.reverseMortgagePlan)
    };
  }
  
  /**
   * Convert storage data back to form fields
   */
  storageDataToFields(data: StoredFinancialData): Record<string, any> {
    return {
      propertyAssets: data.propertyAssets,
      primaryHomeValue: data.primaryHomeValue ?? 0,
      savings: data.savings,
      mortgageBalance: data.mortgageBalance,
      mortgageRate: data.mortgageRate,
      superannuationBalance: data.superannuationBalance,
      partnerSuperBalance: data.partnerSuperBalance ?? 0,
      superannuationRate: data.superannuationRate,
      salary: data.salary,
      partnerSalary: data.partnerSalary,
      expenses: data.expenses,
      currentAge: data.currentAge,
      retireAge: data.retireAge,
      deathAge: data.deathAge,
      savingsGrowthRate: data.savingsGrowthRate,
      propertyGrowthRate: data.propertyGrowthRate,
      propertyRentalYield: data.propertyRentalYield,
      cpiGrowthRate: data.cpiGrowthRate,
      pensionAmount: data.pensionAmount,
      pensionStartAge: data.pensionStartAge,
      partnerPensionAmount: data.partnerPensionAmount,
      partnerPensionStartAge: data.partnerPensionStartAge,
      partnerAge: data.partnerAge,
      partnerRetireAge: data.partnerRetireAge,
      relationshipStatus: data.relationshipStatus,
      isHomeowner: data.isHomeowner,
      lifeEvents: data.lifeEvents ?? [],
      userNpsContributionYears: data.userNpsContributionYears,
      partnerNpsContributionYears: data.partnerNpsContributionYears,
      reverseMortgagePlan: normalizeReverseMortgagePlan(data.reverseMortgagePlan)
    };
  }

  /**
   * Convert storage data to FinancialProfile for calculations
   */
  storageDataToFinancialProfile(data: StoredFinancialData): FinancialProfile {
    return {
      propertyAssets: data.propertyAssets,
      primaryHomeValue: data.primaryHomeValue ?? 0,
      savings: data.savings,
      mortgageBalance: data.mortgageBalance,
      mortgageRate: data.mortgageRate,
      superannuationBalance: data.superannuationBalance,
      partnerSuperBalance: data.partnerSuperBalance ?? 0,
      superannuationRate: data.superannuationRate,
      salary: data.salary,
      partnerSalary: data.partnerSalary,
      expenses: data.expenses,
      currentAge: data.currentAge,
      retireAge: data.retireAge,
      deathAge: data.deathAge,
      savingsGrowthRate: data.savingsGrowthRate,
      propertyGrowthRate: data.propertyGrowthRate,
      propertyRentalYield: data.propertyRentalYield,
      cpiGrowthRate: data.cpiGrowthRate,
      partnerAge: data.partnerAge,
      partnerRetireAge: data.partnerRetireAge,
      relationshipStatus: data.relationshipStatus,
      isHomeowner: data.isHomeowner,
      lifeEvents: data.lifeEvents ?? [],
      userNpsContributionYears: data.userNpsContributionYears,
      partnerNpsContributionYears: data.partnerNpsContributionYears,
      reverseMortgagePlan: normalizeReverseMortgagePlan(data.reverseMortgagePlan)
    };
  }

  /**
   * Clear all stored data
   */
  clearStorage(locale = 'au'): void {
    this.cancelPendingSave(locale);
    this.sessionOnlyData.delete(locale);
    try {
      localStorage.removeItem(getStorageKey(locale));
    } catch (error) {
      console.error('Failed to clear localStorage:', error);
    }
  }

  /**
   * Check if we have any saved data
   */
  hasSavedData(locale = 'au'): boolean {
    try {
      const data = this.loadFromStorage(locale);
      return data !== null;
    } catch {
      return false;
    }
  }
  
  /**
   * Get default form values
   */
  getDefaultValues(): StoredFinancialData {
    return {
      propertyAssets: 0,
      primaryHomeValue: 0,
      savings: 0,
      mortgageBalance: 0,
      mortgageRate: 0.06, // 6%
      superannuationBalance: 0,
      partnerSuperBalance: 0,
      superannuationRate: 0.07, // 7%
      salary: 0,
      partnerSalary: 0,
      expenses: 0,
      currentAge: 30,
      retireAge: 65,
      deathAge: 90,
      savingsGrowthRate: 0.025, // 2.5%
      propertyGrowthRate: 0.03, // 3%
      propertyRentalYield: 0.033, // 3.3%
      cpiGrowthRate: 0.03, // 3%
      pensionAmount: 0,
      pensionStartAge: 67,
      partnerPensionAmount: 0,
      partnerPensionStartAge: 67,
      partnerAge: 30,
      partnerRetireAge: 65,
      relationshipStatus: 'single',
      isHomeowner: false,
      zeroNetWorthAtDeath: false,
      lifeEvents: [],
      reverseMortgagePlan: getDefaultReverseMortgagePlan()
    };
  }
  
  /**
   * Load data or return defaults if none exists
   */
  loadOrDefault(locale = 'au'): StoredFinancialData {
    const saved = this.loadFromStorage(locale);
    return saved
      ? { ...this.getDefaultValues(), ...saved, reverseMortgagePlan: normalizeReverseMortgagePlan(saved.reverseMortgagePlan) }
      : this.getDefaultValues();
  }
  
  /**
   * Cancel any pending auto-save
   */
  cancelAutoSave(): void {
    for (const locale of this.pendingSaves.keys()) {
      this.cancelPendingSave(locale);
    }
  }

  private cancelPendingSave(locale: string): void {
    const pending = this.pendingSaves.get(locale);
    if (!pending) return;

    window.clearTimeout(pending.timeout);
    this.pendingSaves.delete(locale);
  }
}

// Export singleton instance
export const formStorageService = new FormStorageService();
