import type { InjectionKey, Ref } from 'vue';
import { formStorageService, getDefaultReverseMortgagePlan, type StoredFinancialData } from '../services/formStorageService';
import type { HousePurchasePlan } from './models/FinancialTypes';

export const plannerDraftKey: InjectionKey<{
  errors: Ref<Record<string, DraftError>>;
  isActive: (field: string) => boolean;
  setPending: (field: string, pending: boolean) => void;
}> = Symbol('planner draft');

type DraftError = 'number' | 'age' | 'retirement' | 'end_age' | 'partner_retirement'
  | 'purchase_age' | 'event_age' | 'reverse_age' | 'heas_age' | 'rate' | 'yield' | 'contribution_years' | 'invalid';

export function parsePlannerNumber(text: string, kind: 'number' | 'currency' | 'percentage' = 'number'): number {
  let input = text.trim();
  if (kind === 'currency') input = input.replace(/^([+-]?)[$₩]\s*/, '$1');
  if (kind === 'percentage') input = input.replace(/\s*%$/, '');
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(input)) return NaN;
  const value = Number(input.replace(/,/g, ''));
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return NaN;
  return kind === 'percentage' ? value / 100 : value;
}

const within = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const whole = (value: unknown, min: number, max: number) => within(value, min, max) && Number.isInteger(value);
export const isPlanObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const partnerFields = ['partnerAge', 'partnerRetireAge', 'partnerSalary', 'partnerSuperBalance', 'partnerNpsContributionYears'] as const;
const purchaseFields = ['purchaseAge', 'purchasePrice', 'downPaymentPercent'] as const;
const reverseAmountFields = ['initialDrawdown', 'scheduledAnnualDrawdown', 'annualFee', 'setupFee', 'annualRepayment'] as const;
const reverseRateFields = ['drawdownGrowthRate', 'annualInterestRate', 'repaymentGrowthRate'] as const;
const heasFields = ['governmentFortnightlyPayment', 'governmentAdvancePayment', 'governmentMaximumLoan'] as const;
const reverseFields = ['startAge', ...reverseAmountFields, ...reverseRateFields, ...heasFields] as const;
const reverseFieldId = (field: string) => `reverseMortgage${field[0].toUpperCase()}${field.slice(1)}`;
const heasFieldIds = new Set(heasFields.map(reverseFieldId));
const partnerFieldIds = new Set<string>(partnerFields);
const purchaseFieldIds = new Set<string>(purchaseFields);
const reverseFieldIds = new Set(reverseFields.map(reverseFieldId));

export const getDefaultHousePurchasePlan = (): HousePurchasePlan =>
  ({ enabled: false, purchaseAge: 35, purchasePrice: 0, downPaymentPercent: 20 });
export const getReverseMortgageMinimumAge = (productType: unknown): number => productType === 'heas' ? 67 : 60;

export function isPlannerFieldActive(data: StoredFinancialData, field: string): boolean {
  if (partnerFieldIds.has(field)) return data.relationshipStatus === 'couple';
  if (purchaseFieldIds.has(field)) return data.housePurchasePlan?.enabled === true;
  if (reverseFieldIds.has(field)) {
    const reverse = data.reverseMortgagePlan;
    if (!reverse?.enabled) return false;
    if (field === 'reverseMortgageStartAge') return true;
    return heasFieldIds.has(field) === (reverse.productType === 'heas');
  }
  return true;
}

type AcceptedDraft = Pick<StoredFinancialData, 'partnerRetireAge' | 'lifeEvents'> & { retireAge?: number };

export function restorePlannerDraft(value: unknown): StoredFinancialData | null {
  const defaults = formStorageService.getDefaultValues();
  if (!isPlanObject(value) || !Object.keys(value).some(key => Object.prototype.hasOwnProperty.call(defaults, key))) return null;
  const merged = { ...defaults, ...value } as StoredFinancialData;
  // Older saved plans can omit recently added reverse mortgage fields.
  if (isPlanObject(value.reverseMortgagePlan)) {
    merged.reverseMortgagePlan = { ...getDefaultReverseMortgagePlan(), ...value.reverseMortgagePlan };
  }
  // A saved retirement age may be in the past. New edits still validate against the restored age.
  const { data, errors } = preparePlannerDraft(merged, defaults, {
    retireAge: merged.retireAge,
    partnerRetireAge: merged.partnerRetireAge,
    lifeEvents: Array.isArray(merged.lifeEvents) ? merged.lifeEvents.filter(isPlanObject) : undefined
  });
  return Object.keys(errors).length ? null : data;
}

export function preparePlannerDraft(data: StoredFinancialData, fallback: StoredFinancialData, accepted?: AcceptedDraft) {
  const inactiveErrors = new Set<string>();
  const errors = validatePlannerDraft(data, accepted, inactiveErrors);
  if (!inactiveErrors.size) return { data, errors };

  const normalized = { ...data };
  for (const field of partnerFields) {
    if (inactiveErrors.has(field)) Object.assign(normalized, { [field]: fallback[field] });
  }
  if (data.housePurchasePlan) {
    const house = { ...data.housePurchasePlan };
    const previousHouse = fallback.housePurchasePlan ?? getDefaultHousePurchasePlan();
    for (const field of purchaseFields) {
      if (inactiveErrors.has(field)) house[field] = previousHouse[field];
    }
    normalized.housePurchasePlan = house;
  }
  if (data.reverseMortgagePlan) {
    const reverse = { ...data.reverseMortgagePlan };
    const previousReverse = fallback.reverseMortgagePlan ?? getDefaultReverseMortgagePlan();
    for (const field of reverseFields) {
      if (inactiveErrors.has(reverseFieldId(field))) Object.assign(reverse, { [field]: previousReverse[field] });
    }
    normalized.reverseMortgagePlan = reverse;
  }
  return { data: normalized, errors };
}

export function validatePlannerDraft(
  data: StoredFinancialData,
  accepted?: AcceptedDraft,
  inactiveErrors?: Set<string>
): Record<string, DraftError> {
  const errors: Record<string, DraftError> = {};
  const check = (key: string, valid: boolean, message: DraftError) => {
    if (valid) return;
    if (isPlannerFieldActive(data, key)) errors[key] = message;
    else inactiveErrors?.add(key);
  };
  for (const key of ['propertyAssets', 'savings', 'mortgageBalance', 'superannuationBalance', 'salary', 'expenses'] as const) {
    check(key, within(data[key]), 'number');
  }
  for (const key of ['primaryHomeValue', 'krPensionBalance', 'partnerSuperBalance'] as const) {
    check(key, data[key] === undefined || within(data[key]), 'number');
  }
  for (const key of ['mortgageRate', 'superannuationRate', 'savingsGrowthRate', 'propertyGrowthRate', 'cpiGrowthRate'] as const) {
    check(key, within(data[key], 0, 1), 'rate');
  }
  check('propertyRentalYield', within(data.propertyRentalYield, 0, 0.2), 'yield');
  check('currentAge', whole(data.currentAge, 18, 100), 'age');
  check('retireAge', whole(data.retireAge, 18, 100), 'age');
  if (accepted && !errors.currentAge && !errors.retireAge) {
    check('retireAge', data.retireAge === accepted.retireAge || data.retireAge >= data.currentAge, 'retirement');
  }
  check('deathAge', whole(data.deathAge, 18, 120) &&
    (!whole(data.retireAge, 18, 100) || data.deathAge >= data.retireAge) &&
    (!whole(data.currentAge, 18, 100) || data.deathAge >= data.currentAge), 'end_age');
  check('relationshipStatus', ['single', 'couple'].includes(data.relationshipStatus), 'invalid');
  check('isHomeowner', typeof data.isHomeowner === 'boolean', 'invalid');
  check('zeroNetWorthAtDeath', data.zeroNetWorthAtDeath === undefined || typeof data.zeroNetWorthAtDeath === 'boolean', 'invalid');
  for (const key of ['userNpsContributionYears', 'partnerNpsContributionYears'] as const) {
    check(key, data[key] === undefined || whole(data[key], 0, 40), 'contribution_years');
  }
  check('partnerAge', whole(data.partnerAge, 18, 100), 'age');
  check('partnerRetireAge', whole(data.partnerRetireAge, 18, 100), 'age');
  check('partnerSalary', within(data.partnerSalary), 'number');
  if (accepted && whole(data.partnerAge, 18, 100) && whole(data.partnerRetireAge, 18, 100)) {
    check('partnerRetireAge', data.partnerRetireAge === accepted.partnerRetireAge || data.partnerRetireAge >= data.partnerAge, 'partner_retirement');
  }

  const house = data.housePurchasePlan;
  if (house !== undefined) {
    check('housePurchasePlan', isPlanObject(house) && typeof house.enabled === 'boolean', 'invalid');
    if (isPlanObject(house)) {
      check('purchaseAge', whole(house.purchaseAge, 18, 120) &&
        (!house.enabled || (house.purchaseAge > data.currentAge && house.purchaseAge < data.deathAge)), 'purchase_age');
      check('purchasePrice', within(house.purchasePrice), 'number');
      check('downPaymentPercent', within(house.downPaymentPercent, 0, 100), 'rate');
    }
  }

  if (data.lifeEvents !== undefined) {
    check('lifeEvents', Array.isArray(data.lifeEvents), 'invalid');
    if (Array.isArray(data.lifeEvents)) {
      const ids = new Set<string>();
      const acceptedAges = new Map(accepted?.lifeEvents?.map(event => [event.id, event.age]));
      for (const event of data.lifeEvents) {
        if (!isPlanObject(event) || typeof event.id !== 'string' || !event.id || ids.has(event.id) ||
          typeof event.label !== 'string' || (event.type !== 'income' && event.type !== 'expense')) {
          errors.lifeEvents = 'invalid';
          continue;
        }
        ids.add(event.id);
        // Keep historical events on restore and keep previously accepted event ages.
        const minimumAge = !accepted || acceptedAges.get(event.id) === event.age ? 18 : data.currentAge;
        check(`event-age-${event.id}`, whole(event.age, minimumAge, data.deathAge), 'event_age');
        check(`event-amount-${event.id}`, within(event.amount), 'number');
      }
    }
  }

  const reverse = data.reverseMortgagePlan;
  if (reverse !== undefined) {
    check('reverseMortgagePlan', isPlanObject(reverse) &&
      typeof reverse.enabled === 'boolean' && typeof reverse.payOffExistingMortgage === 'boolean' &&
      (reverse.productType === undefined || reverse.productType === 'heas' || reverse.productType === 'private'), 'invalid');
    if (isPlanObject(reverse)) {
      const minimumStart = Math.max(data.currentAge, getReverseMortgageMinimumAge(reverse.productType));
      check('reverseMortgageStartAge', whole(reverse.startAge, 0, 120) &&
        (!reverse.enabled || whole(reverse.startAge, minimumStart, data.deathAge)),
        reverse.productType === 'heas' ? 'heas_age' : 'reverse_age');
      for (const field of reverseAmountFields) {
        check(reverseFieldId(field), within(reverse[field]), 'number');
      }
      for (const field of reverseRateFields) {
        check(reverseFieldId(field), within(reverse[field], 0, 1), 'rate');
      }
      for (const field of heasFields) {
        check(reverseFieldId(field), reverse[field] === undefined || within(reverse[field]), 'number');
      }
    }
  }
  return errors;
}
