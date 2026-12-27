import { describe, expect, it } from 'vitest';
import {
  compareRetirementAges,
  DEFAULT_RETIREMENT_COMPARISON_AGES,
  findFirstCashShortfall,
  calculateFinancialPlanModular,
  auCountryConfig,
  krCountryConfig,
  type FinancialProfile,
  type RetirementAgeComparison
} from 'shared-calculations';

// A homeowner with a mortgage, modest super, and spending that outlasts it after retiring at 62.
const household: FinancialProfile = {
  propertyAssets: 0,
  primaryHomeValue: 900_000,
  savings: 50_000,
  mortgageBalance: 400_000,
  superannuationBalance: 150_000,
  mortgageRate: 0.06,
  superannuationRate: 0.07,
  savingsGrowthRate: 0.025,
  propertyGrowthRate: 0.03,
  propertyRentalYield: 0.033,
  cpiGrowthRate: 0.025,
  salary: 120_000,
  partnerSalary: 0,
  expenses: 60_000,
  currentAge: 45,
  retireAge: 65,
  deathAge: 90,
  partnerAge: 45,
  partnerRetireAge: 65,
  relationshipStatus: 'single',
  isHomeowner: true
};

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(item => deepFreeze(item));
    Object.freeze(value);
  }
  return value;
}

// The reference the comparison must agree with: the shared orchestrator run on a hand-built clone.
const reference = (profile: FinancialProfile, retireAge: number) =>
  calculateFinancialPlanModular({ ...profile, retireAge }, auCountryConfig).projection;

const base = (comparison: RetirementAgeComparison) => comparison.stressTests[0].outcomes;

describe('compareRetirementAges projection', () => {
  it('projects the household as entered at 62 and 65, changing only the retirement age', () => {
    const comparison = compareRetirementAges(household, auCountryConfig);

    expect(comparison.retirementAges).toEqual([...DEFAULT_RETIREMENT_COMPARISON_AGES]);
    expect(comparison.planRetireAge).toBe(65);
    expect(comparison.hasMortgage).toBe(true);
    expect(comparison.inputValid).toBe(true);
    const [at62, at65] = base(comparison);
    expect(at62.status).toBe('projected');
    expect(at65.status).toBe('projected');

    for (const [outcome, age] of [[at62, 62], [at65, 65]] as const) {
      const rows = reference(household, age);
      const retirementYear = rows.find(row => row.age === age)!;
      const first = rows.find(row => (row.fundingShortfall ?? 0) >= 0.5);
      expect(outcome.retirementYearsInPlan).toBe(90 - age);
      expect(outcome.mortgageDebtAtRetirement).toBe(retirementYear.mortgageBalance);
      expect(outcome.reverseMortgageDebtAtRetirement).toBe(0);
      expect(outcome.firstShortfall?.age).toBe(first?.age);
      expect(outcome.firstShortfall?.amount).toBe(first?.fundingShortfall);
      expect(outcome.firstPensionAge).toBe(rows.find(row => row.pensionIncome > 0)?.age);
    }
    // Retiring three years earlier means three fewer years of pay and principal repayments.
    expect(at62.mortgageDebtAtRetirement!).toBeGreaterThan(at65.mortgageDebtAtRetirement!);
    expect(at62.mortgageDebtAtRetirement!).toBeGreaterThan(0);
  });

  it('pins the modelled figures for the reference household', () => {
    const [baseCase, higherRate, lowerReturns] = compareRetirementAges(household).stressTests;
    const brief = (outcome: typeof baseCase.outcomes[number]) => [
      Math.round(outcome.mortgageDebtAtRetirement!),
      outcome.firstShortfall?.age ?? null,
      Math.round(outcome.firstShortfall?.amountToday ?? 0),
      outcome.firstPensionAge
    ];
    // Base case: retiring at 62 runs out of money at 82; retiring at 65 holds out to 90.
    expect(baseCase.outcomes.map(brief)).toEqual([[335_540, 82, 5_192, 67], [308_209, null, 0, 68]]);
    expect(higherRate.outcomes.map(brief)).toEqual([[400_000, 79, 41_246, 67], [400_000, 88, 7_752, 67]]);
    expect(lowerReturns.outcomes.map(brief)).toEqual([[335_540, 74, 29_041, 67], [308_209, 82, 453, 67]]);
  });

  it('reports the shortfall amount in today’s money using the plan’s CPI rate', () => {
    const [at62] = base(compareRetirementAges(household));
    const shortfall = at62.firstShortfall!;
    expect(shortfall.yearsFromNow).toBe(shortfall.age - household.currentAge);
    expect(shortfall.amountToday).toBe(shortfall.amount / (1 + household.cpiGrowthRate) ** shortfall.yearsFromNow);
    expect(shortfall.amountToday).toBeLessThan(shortfall.amount);
  });

  it('reports no shortfall when the plan holds out through the horizon', () => {
    const [at62, at65] = base(compareRetirementAges({ ...household, expenses: 10_000 }));
    expect(at62.firstShortfall).toBeNull();
    expect(at65.firstShortfall).toBeNull();
    expect(reference({ ...household, expenses: 10_000 }, 62).some(row => (row.fundingShortfall ?? 0) >= 0.5)).toBe(false);
  });

  it('never mutates the entered profile or its nested plans', () => {
    const profile = deepFreeze({
      ...household,
      lifeEvents: [{ id: 'roof', label: 'New roof', age: 70, type: 'expense' as const, amount: 15_000 }],
      housePurchasePlan: { enabled: false, purchaseAge: 35, purchasePrice: 0, downPaymentPercent: 20 }
    });
    const before = JSON.stringify(profile);

    expect(() => compareRetirementAges(profile, auCountryConfig)).not.toThrow();
    expect(JSON.stringify(profile)).toBe(before);
    expect(profile.retireAge).toBe(65);
  });

  it('uses the country rules it is given', () => {
    const australian = base(compareRetirementAges(household, auCountryConfig));
    const korean = base(compareRetirementAges(household, krCountryConfig));
    expect(korean[0].firstPensionAge).not.toBe(australian[0].firstPensionAge);
  });
});

describe('ages that are no longer available', () => {
  it('marks an age the household has already passed instead of projecting it', () => {
    const [at62, at65] = base(compareRetirementAges({ ...household, currentAge: 63, partnerAge: 63 }));
    expect(at62.status).toBe('age-past');
    expect(at62).toMatchObject({
      retirementYearsInPlan: null, mortgageDebtAtRetirement: null, firstShortfall: null, firstPensionAge: null
    });
    expect(at65.status).toBe('projected');
    // Nothing was run for the past age, so it cannot differ from the rule above.
    expect(at65.mortgageDebtAtRetirement).toBe(
      reference({ ...household, currentAge: 63, partnerAge: 63 }, 65).find(row => row.age === 65)!.mortgageBalance);
  });

  it('treats the current age as retire-this-year, not as passed', () => {
    const [at62] = base(compareRetirementAges({ ...household, currentAge: 62, partnerAge: 62 }));
    expect(at62.status).toBe('projected');
    expect(at62.retirementYearsInPlan).toBe(28);
  });

  it('reports both ages as passed once the household is older than both', () => {
    const outcomes = base(compareRetirementAges({ ...household, currentAge: 66, partnerAge: 66 }));
    expect(outcomes.map(outcome => outcome.status)).toEqual(['age-past', 'age-past']);
  });
});

describe('horizon that cannot reach retirement', () => {
  it('reports the option the plan end age cuts off and projects the other', () => {
    const comparison = compareRetirementAges({ ...household, currentAge: 60, partnerAge: 60, deathAge: 64 });
    const [at62, at65] = base(comparison);
    expect(at65).toMatchObject({ status: 'horizon-too-short', planEndAge: 64, retirementYearsInPlan: null, firstShortfall: null });
    expect(at62).toMatchObject({ status: 'projected', planEndAge: 64, retirementYearsInPlan: 2 });
    expect(at62.mortgageDebtAtRetirement).toBe(
      reference({ ...household, currentAge: 60, partnerAge: 60, deathAge: 64 }, 62).find(row => row.age === 62)!.mortgageBalance);
  });

  it('flags a plan that ends in the retirement year itself with no retirement years', () => {
    const [at62, at65] = base(compareRetirementAges({ ...household, currentAge: 60, partnerAge: 60, deathAge: 62 }));
    expect(at62).toMatchObject({ status: 'projected', retirementYearsInPlan: 0, firstShortfall: null });
    expect(at65.status).toBe('horizon-too-short');
  });

  it('uses the entered plan end age, not the retirement age, for the no-shortfall horizon', () => {
    const [at62] = base(compareRetirementAges({ ...household, deathAge: 75 }));
    expect(at62).toMatchObject({ planEndAge: 75, retirementYearsInPlan: 13 });
  });
});

describe('plan without a mortgage', () => {
  const renter: FinancialProfile = {
    ...household, isHomeowner: false, primaryHomeValue: undefined, mortgageBalance: 0
  };

  it('reports no mortgage and marks the higher-interest test as not applicable', () => {
    const comparison = compareRetirementAges(renter);
    expect(comparison.hasMortgage).toBe(false);
    const [baseCase, higherRate, lowerReturns] = comparison.stressTests;
    expect(baseCase.outcomes[0].mortgageDebtAtRetirement).toBe(0);
    expect(higherRate).toMatchObject({ applicable: false, mortgageRate: { from: 0.06, to: 0.08 } });
    expect(higherRate.outcomes).toEqual(baseCase.outcomes);
    expect(lowerReturns.applicable).toBe(true);
  });

  it('still applies the higher-interest test when a planned purchase will create a mortgage', () => {
    const comparison = compareRetirementAges({
      ...renter,
      housePurchasePlan: { enabled: true, purchaseAge: 50, purchasePrice: 700_000, downPaymentPercent: 20 }
    });
    expect(comparison.hasMortgage).toBe(true);
    expect(comparison.stressTests[1].applicable).toBe(true);
    // This household never clears the loan, so the stress leaves the same balance: never less than the base case.
    expect(comparison.stressTests[1].outcomes[0].mortgageDebtAtRetirement)
      .toBeGreaterThanOrEqual(comparison.stressTests[0].outcomes[0].mortgageDebtAtRetirement!);
    expect(comparison.stressTests[1].outcomes[0].mortgageDebtAtRetirement).toBe(560_000);
  });
});

describe('missing inputs', () => {
  it.each([
    ['a non-numeric age', { currentAge: Number.NaN }],
    ['a missing expense', { expenses: undefined as unknown as number }],
    ['a missing rate', { mortgageRate: undefined as unknown as number }]
  ])('reports %s instead of projecting a plan built on it', (_label, patch) => {
    const comparison = compareRetirementAges({ ...household, ...patch });
    expect(comparison.inputValid).toBe(false);
    for (const test of comparison.stressTests) {
      expect(test.outcomes.map(outcome => outcome.status)).toEqual(['invalid-input', 'invalid-input']);
      expect(test.outcomes.every(outcome => outcome.firstShortfall === null && outcome.mortgageDebtAtRetirement === null)).toBe(true);
    }
  });

  it('keeps a valid plan without a partner super balance or optional plans valid', () => {
    expect(compareRetirementAges({ ...household, partnerSuperBalance: undefined }).inputValid).toBe(true);
  });
});

describe('labelled stress tests', () => {
  it('labels each shock with the exact rates it moved', () => {
    const [, higherRate, lowerReturns] = compareRetirementAges(household).stressTests;
    expect(higherRate).toMatchObject({
      applicable: true,
      mortgageRate: { from: 0.06, to: 0.08 },
      savingsGrowthRate: null,
      superannuationRate: null
    });
    expect(lowerReturns).toMatchObject({
      applicable: true,
      mortgageRate: null,
      savingsGrowthRate: { from: 0.025, to: 0.005 },
      superannuationRate: { from: 0.07, to: 0.05 }
    });
  });

  it('keeps a lowered rate at zero and reports that in the label', () => {
    const [, , lowerReturns] = compareRetirementAges({ ...household, savingsGrowthRate: 0.01, superannuationRate: 0 }).stressTests;
    expect(lowerReturns.savingsGrowthRate).toEqual({ from: 0.01, to: 0 });
    expect(lowerReturns.superannuationRate).toEqual({ from: 0, to: 0 });
  });

  it('honours caller-supplied shocks and ages', () => {
    const comparison = compareRetirementAges(household, auCountryConfig, {
      retirementAges: [67, 60], mortgageRateIncrease: 0.015, investmentReturnDecrease: 0.03
    });
    expect(comparison.retirementAges).toEqual([60, 67]);
    expect(comparison.stressTests[1].mortgageRate).toEqual({ from: 0.06, to: 0.075 });
    expect(comparison.stressTests[2].savingsGrowthRate).toEqual({ from: 0.025, to: 0 });
  });

  it('re-runs both ages with only the stressed rate changed', () => {
    const [, higherRate, lowerReturns] = compareRetirementAges(household).stressTests;
    const rows = (profile: FinancialProfile, age: number) => calculateFinancialPlanModular({ ...profile, retireAge: age }).projection;

    expect(higherRate.outcomes[0].firstShortfall?.age)
      .toBe(rows({ ...household, mortgageRate: 0.08 }, 62).find(row => (row.fundingShortfall ?? 0) >= 0.5)?.age);
    expect(lowerReturns.outcomes[1].mortgageDebtAtRetirement)
      .toBe(rows({ ...household, savingsGrowthRate: 0.005, superannuationRate: 0.05 }, 65).find(row => row.age === 65)!.mortgageBalance);
  });

  it('never improves an outcome: stress brings a shortfall forward or leaves it, and adds mortgage debt', () => {
    const [baseCase, higherRate, lowerReturns] = compareRetirementAges(household).stressTests;
    const shortfallAge = (outcome: typeof baseCase.outcomes[number]) => outcome.firstShortfall?.age ?? Infinity;
    for (const stress of [higherRate, lowerReturns]) {
      stress.outcomes.forEach((outcome, index) => {
        expect(shortfallAge(outcome)).toBeLessThanOrEqual(shortfallAge(baseCase.outcomes[index]));
        expect(outcome.mortgageDebtAtRetirement!).toBeGreaterThanOrEqual(baseCase.outcomes[index].mortgageDebtAtRetirement!);
      });
    }
  });
});

describe('findFirstCashShortfall', () => {
  const profile = { currentAge: 45, cpiGrowthRate: 0.025 };

  it('ignores sub-dollar residue and deflates the first real deficit', () => {
    expect(findFirstCashShortfall([{ age: 46, fundingShortfall: 0.25 }, { age: 47 }], profile)).toBeNull();
    expect(findFirstCashShortfall([
      { age: 46, fundingShortfall: 0 },
      { age: 47, fundingShortfall: 5_000 },
      { age: 48, fundingShortfall: 9_000 }
    ], profile)).toEqual({ age: 47, yearsFromNow: 2, amount: 5_000, amountToday: 5_000 / 1.025 ** 2 });
  });
});
