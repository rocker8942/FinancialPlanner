import { describe, expect, it } from 'vitest';
import { formStorageService } from '../../services/formStorageService';
import { optimizeExpenseToZeroNetWorth } from '../calculations/expenseOptimizer';
import { auCountryConfig, calculateFinancialPlanModular, krCountryConfig } from '../calculations/financialPlanOrchestrator';
import { parsePlannerNumber, preparePlannerDraft, restorePlannerDraft, validatePlannerDraft } from '../plannerDraft';

describe('planner drafts', () => {
  it.each(['90.', '$90,000.', '90k', '9,00', '9 000', '9000.0.1', 'Infinity', '0x10', '', '9007199254740992'])(
    'rejects the incomplete or unsupported number %j',
    text => expect(parsePlannerNumber(text, 'currency')).toBeNaN()
  );

  it('preserves grouped currency, decimals and percentage units', () => {
    expect(parsePlannerNumber('$90,000.25', 'currency')).toBe(90000.25);
    expect(parsePlannerNumber('₩50,000,000', 'currency')).toBe(50000000);
    expect(parsePlannerNumber('3.125%', 'percentage')).toBe(0.03125);
  });

  it('validates related ages and leaves an income gap modelable', () => {
    const defaults = formStorageService.getDefaultValues();
    const draft = {
      ...defaults, currentAge: 45, retireAge: 20, deathAge: 40, expenses: 70000, salary: 90000,
      partnerAge: 50, partnerRetireAge: 40, relationshipStatus: 'couple' as const
    };
    expect(validatePlannerDraft(draft, defaults)).toEqual({
      retireAge: 'retirement', deathAge: 'end_age', partnerRetireAge: 'partner_retirement'
    });
    expect(validatePlannerDraft({ ...draft, retireAge: 65, deathAge: 90, partnerRetireAge: 65 }, defaults)).toEqual({});
  });

  it('keeps historical events and retirement ages while rejecting a new past retirement age', () => {
    const event = { id: 'legacy', age: 45, type: 'expense', label: 'Past expense', amount: 400000 };
    expect(restorePlannerDraft({ currentAge: 46, savings: 400000, expenses: 28000, lifeEvents: [event] }))
      .toMatchObject({ currentAge: 46, savings: 400000, expenses: 28000, lifeEvents: [event] });
    const retired = restorePlannerDraft({
      currentAge: 70, retireAge: 60, relationshipStatus: 'couple', partnerAge: 72, partnerRetireAge: 62
    })!;
    expect(retired).toMatchObject({ retireAge: 60, partnerRetireAge: 62 });
    expect(validatePlannerDraft({ ...retired, expenses: 28000 }, retired)).toEqual({});
    expect(validatePlannerDraft({ ...retired, retireAge: 61, partnerRetireAge: 63 }, retired))
      .toEqual({ retireAge: 'retirement', partnerRetireAge: 'partner_retirement' });
    expect(validatePlannerDraft(retired, { ...retired, retireAge: undefined })).toEqual({ retireAge: 'retirement' });
  });

  it('retains accepted historical ages and validates a new or rescheduled event against the horizon', () => {
    const event = { id: 'past', age: 30, type: 'expense' as const, label: 'Past expense', amount: 400000 };
    const accepted = restorePlannerDraft({ currentAge: 30, lifeEvents: [event] })!;
    const aged = { ...accepted, currentAge: 31 };
    expect(validatePlannerDraft(aged, accepted)).toEqual({});
    expect(restorePlannerDraft(aged)?.lifeEvents).toEqual([event]);
    const withAge = (id: string, age: number) => validatePlannerDraft({
      ...aged, lifeEvents: [{ ...event, id, age }]
    }, aged);
    expect(withAge('new', 29)).toEqual({ 'event-age-new': 'event_age' });
    expect(withAge('past', 29)).toEqual({ 'event-age-past': 'event_age' });
    expect(withAge('past', 91)).toEqual({ 'event-age-past': 'event_age' });
    expect(withAge('past', 33)).toEqual({});
    expect(calculateFinancialPlanModular(aged).projection)
      .toEqual(calculateFinancialPlanModular({ ...aged, lifeEvents: [] }).projection);
  });

  it('validates the same start age against the selected reverse mortgage product', () => {
    const privatePlan = restorePlannerDraft({
      currentAge: 62, reverseMortgagePlan: { enabled: true, productType: 'private', startAge: 65 }
    })!;
    const heas = { ...privatePlan.reverseMortgagePlan!, productType: 'heas' as const };
    expect(validatePlannerDraft({ ...privatePlan, reverseMortgagePlan: heas }, privatePlan))
      .toEqual({ reverseMortgageStartAge: 'heas_age' });
    expect(validatePlannerDraft({ ...privatePlan, reverseMortgagePlan: { ...heas, startAge: 67 } }, privatePlan))
      .toEqual({});
  });

  it.each([['AU', auCountryConfig], ['KR', krCountryConfig]] as const)('excludes a retained partner salary from Single calculations for %s', (_name, country) => {
    const single = formStorageService.getDefaultValues();
    const withPartnerSalary = { ...single, partnerSalary: 51000 };
    const forecast = calculateFinancialPlanModular(withPartnerSalary, country);
    expect(forecast.projection[0].spendableIncome).toBe(0);
    expect(forecast).toEqual(calculateFinancialPlanModular(single, country));
    expect(optimizeExpenseToZeroNetWorth(withPartnerSalary, undefined, undefined, country))
      .toEqual(optimizeExpenseToZeroNetWorth(single, undefined, undefined, country));
    const couple = calculateFinancialPlanModular({ ...withPartnerSalary, relationshipStatus: 'couple' }, country);
    expect(couple.projection[0].spendableIncome).toBeGreaterThan(0);
  });

  it('uses previous valid inactive amounts and rejects the same draft when reactivated', () => {
    const previous = restorePlannerDraft({
      partnerSalary: 51000,
      housePurchasePlan: { enabled: false, purchaseAge: 35, purchasePrice: 400000, downPaymentPercent: 20 },
      reverseMortgagePlan: { governmentFortnightlyPayment: 100 }
    })!;
    const draft = {
      ...previous,
      partnerSalary: NaN,
      housePurchasePlan: { ...previous.housePurchasePlan!, purchasePrice: NaN },
      reverseMortgagePlan: { ...previous.reverseMortgagePlan!, enabled: true, productType: 'private' as const, governmentFortnightlyPayment: NaN }
    };
    expect(preparePlannerDraft(draft, previous, previous)).toEqual({
      data: { ...previous, reverseMortgagePlan: { ...previous.reverseMortgagePlan, enabled: true, productType: 'private' } },
      errors: {}
    });
    expect(validatePlannerDraft({
      ...draft,
      relationshipStatus: 'couple',
      housePurchasePlan: { ...draft.housePurchasePlan, enabled: true },
      reverseMortgagePlan: { ...draft.reverseMortgagePlan, productType: 'heas' }
    }, previous)).toMatchObject({
      partnerSalary: 'number', purchasePrice: 'number', reverseMortgageGovernmentFortnightlyPayment: 'number'
    });
    expect(restorePlannerDraft({
      partnerSalary: null,
      housePurchasePlan: { enabled: false, purchaseAge: 35, purchasePrice: null, downPaymentPercent: 20 },
      reverseMortgagePlan: { enabled: true, productType: 'private', governmentFortnightlyPayment: null }
    })).toMatchObject({ partnerSalary: 0, housePurchasePlan: { purchasePrice: 0 } });
  });

  it('migrates missing legacy defaults without accepting malformed persisted fields', () => {
    expect(restorePlannerDraft({ currentAge: 45, reverseMortgagePlan: { enabled: false } })).toMatchObject({
      currentAge: 45, retireAge: 65, reverseMortgagePlan: { enabled: false, startAge: 67 }
    });
    expect(restorePlannerDraft({ expenses: '9000' })).toBeNull();
    expect(restorePlannerDraft({ lifeEvents: [null], currentAge: 45 })).toBeNull();
    expect(restorePlannerDraft({ currentAge: 45, reverseMortgagePlan: { enabled: 'true' } })).toBeNull();
    expect(restorePlannerDraft({ currentAge: 45, housePurchasePlan: { enabled: true, purchaseAge: 44, purchasePrice: 500000, downPaymentPercent: 20 } })).toBeNull();
  });

  it.each([0, 90000])('reports the actual residual for the rounded suggestion at salary %i', salary => {
    const profile = { ...formStorageService.getDefaultValues(), salary };
    const result = optimizeExpenseToZeroNetWorth(profile);
    const forecast = calculateFinancialPlanModular({ ...profile, expenses: result.optimalExpense });
    expect(result.feasible).toBe(true);
    expect(Number.isInteger(result.optimalExpense)).toBe(true);
    expect(result.finalWealth).toBe(forecast.finalNetSavings);
    if (!salary) expect(result.finalWealth).toBeGreaterThan(0);
  });

  it('reports no feasible recommendation when a mortgage cannot be supported at zero spending', () => {
    const profile = { ...formStorageService.getDefaultValues(), mortgageBalance: 50000, expenses: 28000 };
    const result = optimizeExpenseToZeroNetWorth(profile);
    expect(result).toMatchObject({ feasible: false, optimalExpense: 0, limitingFactor: 'working-cash-flow' });
  });

  it('rounds down when rounding up would exceed the working cash-flow limit', () => {
    const profile = formStorageService.getDefaultValues();
    const result = optimizeExpenseToZeroNetWorth(profile);
    const minWorkingCash = (expenses: number) => Math.min(...calculateFinancialPlanModular({ ...profile, expenses })
      .projection.filter(row => row.age <= profile.retireAge).map(row => row.rawSavings));
    expect(result).toMatchObject({ feasible: true, limitingFactor: 'working-cash-flow' });
    expect(minWorkingCash(result.optimalExpense)).toBeGreaterThanOrEqual(-1000);
    expect(minWorkingCash(result.optimalExpense + 1)).toBeLessThan(-1000);
  });

  it('identifies the first year expenses exceed funds available in the model', () => {
    const profile = { ...formStorageService.getDefaultValues(), currentAge: 45, expenses: 70000, savings: 120000 };
    const { projection } = calculateFinancialPlanModular(profile);
    expect(projection.find(row => (row.fundingShortfall ?? 0) > 0)?.age).toBe(47);
  });

  it('uses closing cash after a same-year income event for the first annual shortfall', () => {
    const profile = {
      ...formStorageService.getDefaultValues(), expenses: 10000,
      lifeEvents: [{ id: 'bridge', age: 31, type: 'income' as const, label: 'Other income', amount: 11000 }]
    };
    const { projection } = calculateFinancialPlanModular(profile);
    expect(projection.find(row => row.age === 31)).toMatchObject({ rawSavings: 700, fundingShortfall: 0 });
    expect(projection.find(row => (row.fundingShortfall ?? 0) > 0)?.age).toBe(32);
  });
});
