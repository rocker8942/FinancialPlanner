import type {
  ReverseMortgageAssumptions,
  ReverseMortgageCalculationInput,
  ReverseMortgageProjectionResult,
  ReverseMortgageValidationErrorCode,
  ReverseMortgageValidationResult,
  ReverseMortgageYear
} from '../types.js';

export const DEFAULT_AU_PRIVATE_REVERSE_MORTGAGE_ASSUMPTIONS: ReverseMortgageAssumptions = {
  minimumBorrowerAge: 60,
  lvrAtMinimumAge: 0.15,
  lvrAnnualIncrease: 0.01,
  maximumLvr: 0.5,
  settlementDebtCapRate: 1
};

export function calculateReverseMortgageProjection(
  input: ReverseMortgageCalculationInput
): ReverseMortgageProjectionResult {
  const assumptions = input.assumptions ?? DEFAULT_AU_PRIVATE_REVERSE_MORTGAGE_ASSUMPTIONS;

  if (!input.plan.enabled) {
    return {
      validation: DISABLED_REVERSE_MORTGAGE_VALIDATION,
      years: buildDisabledYears(input, assumptions)
    };
  }

  const validation = validateReverseMortgageInput(input, assumptions);
  if (!validation.isEligible) {
    return {
      validation,
      years: buildDisabledYears(input, assumptions)
    };
  }

  const years: ReverseMortgageYear[] = [];
  let uncappedDebt = 0;

  for (let age = input.currentAge; age <= input.deathAge; age++) {
    const yearsFromStart = age - input.currentAge;
    const activeYearIndex = age - input.plan.startAge;
    const isActive = activeYearIndex >= 0;
    const isStartYear = activeYearIndex === 0;
    const homeValue = input.homeValue * Math.pow(1 + input.propertyGrowthRate, yearsFromStart);
    const isHeas = input.plan.productType === 'heas';
    const requestedInitialDrawdown = isStartYear
      ? (isHeas ? (input.plan.governmentAdvancePayment ?? 0) : input.plan.initialDrawdown)
      : 0;
    const requestedScheduledDrawdown = isActive
      ? (isHeas
        ? (input.plan.governmentFortnightlyPayment ?? 0) * 26
        : input.plan.scheduledAnnualDrawdown * Math.pow(1 + input.plan.drawdownGrowthRate, activeYearIndex))
      : 0;
    const existingMortgagePayoff = isStartYear && !isHeas && input.plan.payOffExistingMortgage
      ? input.existingMortgageBalance
      : 0;
    const fees = isHeas ? 0 : isActive ? input.plan.annualFee + (isStartYear ? input.plan.setupFee : 0) : 0;
    const maximumLoan = isHeas ? (input.plan.governmentMaximumLoan ?? 0) : 0;
    const availableLoan = maximumLoan > 0
      ? Math.max(0, maximumLoan - uncappedDebt - existingMortgagePayoff - fees)
      : Number.POSITIVE_INFINITY;
    const initialDrawdown = Math.min(requestedInitialDrawdown, availableLoan);
    const scheduledDrawdown = Math.min(
      requestedScheduledDrawdown,
      Math.max(0, availableLoan - initialDrawdown)
    );
    const cashProceedsToSavings = initialDrawdown + scheduledDrawdown;
    const requestedRepayment = isActive
      ? (isHeas ? 0 : input.plan.annualRepayment * Math.pow(1 + input.plan.repaymentGrowthRate, activeYearIndex))
      : 0;
    const debtBeforeRepayment = Math.max(
      0,
      uncappedDebt + initialDrawdown + scheduledDrawdown + existingMortgagePayoff + fees
    );
    const repayment = Math.min(requestedRepayment, debtBeforeRepayment);

    const debtBeforeInterest = debtBeforeRepayment - repayment;
    const annualInterest = debtBeforeInterest * (isActive ? input.plan.annualInterestRate : 0);
    uncappedDebt = debtBeforeInterest + annualInterest;

    years.push(buildYear({
      age,
      homeValue,
      initialDrawdown,
      scheduledDrawdown,
      cashProceedsToSavings,
      existingMortgagePayoff,
      fees,
      repayment,
      annualInterest,
      uncappedDebt,
      assumptions
    }));
  }

  return { validation, years };
}

function validateReverseMortgageInput(
  input: ReverseMortgageCalculationInput,
  assumptions: ReverseMortgageAssumptions
): ReverseMortgageValidationResult {
  const errors: ReverseMortgageValidationErrorCode[] = [];
  const isHeas = input.plan.productType === 'heas';
  const maximumLvr = isHeas ? 0 : calculateMaximumLvr(input.plan.startAge, assumptions);
  const maximumInitialDebt = isHeas
    ? (input.plan.governmentMaximumLoan ?? 0)
    : (input.homeValue > 0 ? input.homeValue * maximumLvr : 0);
  const requestedInitialDebt = isHeas
    ? (input.plan.governmentAdvancePayment ?? 0)
    : input.plan.initialDrawdown + (input.plan.payOffExistingMortgage ? input.existingMortgageBalance : 0);

  const minimumStartAge = isHeas ? 67 : assumptions.minimumBorrowerAge;
  if (input.plan.enabled && input.plan.startAge < minimumStartAge) {
    errors.push('minimum-age');
  }
  if (assumptions.minimumBorrowerAge < 0) {
    errors.push('assumption-minimum-age');
  }
  if (assumptions.lvrAtMinimumAge < 0 || assumptions.lvrAtMinimumAge > 1) {
    errors.push('assumption-lvr-at-minimum-age');
  }
  if (assumptions.lvrAnnualIncrease < 0) {
    errors.push('assumption-lvr-annual-increase');
  }
  if (assumptions.maximumLvr < assumptions.lvrAtMinimumAge || assumptions.maximumLvr > 1) {
    errors.push('assumption-maximum-lvr');
  }
  if (assumptions.settlementDebtCapRate < 0 || assumptions.settlementDebtCapRate > 1) {
    errors.push('assumption-settlement-debt-cap-rate');
  }
  if (input.homeValue <= 0) {
    errors.push('home-value');
  }
  if (input.deathAge < input.currentAge || input.plan.startAge > input.deathAge) {
    errors.push('age-range');
  }
  if (isHeas && maximumInitialDebt > 0 && requestedInitialDebt > maximumInitialDebt) {
    errors.push('lvr-exceeded');
  } else if (!isHeas && requestedInitialDebt > maximumInitialDebt) {
    errors.push('lvr-exceeded');
  }

  return {
    isEligible: errors.length === 0,
    errors,
    maximumInitialDebt,
    maximumLvr
  };
}

const DISABLED_REVERSE_MORTGAGE_VALIDATION: ReverseMortgageValidationResult = {
  isEligible: true,
  errors: [],
  maximumInitialDebt: 0,
  maximumLvr: 0
};

function calculateMaximumLvr(age: number, assumptions: ReverseMortgageAssumptions): number {
  const yearsAboveMinimum = Math.max(0, age - assumptions.minimumBorrowerAge);
  return Math.min(
    assumptions.maximumLvr,
    assumptions.lvrAtMinimumAge + yearsAboveMinimum * assumptions.lvrAnnualIncrease
  );
}

function buildDisabledYears(
  input: ReverseMortgageCalculationInput,
  assumptions: ReverseMortgageAssumptions
): readonly ReverseMortgageYear[] {
  const years: ReverseMortgageYear[] = [];

  for (let age = input.currentAge; age <= input.deathAge; age++) {
    const yearsFromStart = age - input.currentAge;
    years.push(buildYear({
      age,
      homeValue: input.homeValue * Math.pow(1 + input.propertyGrowthRate, yearsFromStart),
      initialDrawdown: 0,
      scheduledDrawdown: 0,
      cashProceedsToSavings: 0,
      existingMortgagePayoff: 0,
      fees: 0,
      repayment: 0,
      annualInterest: 0,
      uncappedDebt: 0,
      assumptions
    }));
  }

  return years;
}

type BuildYearInput = {
  readonly age: number;
  readonly homeValue: number;
  readonly initialDrawdown: number;
  readonly scheduledDrawdown: number;
  readonly cashProceedsToSavings: number;
  readonly existingMortgagePayoff: number;
  readonly fees: number;
  readonly repayment: number;
  readonly annualInterest: number;
  readonly uncappedDebt: number;
  readonly assumptions: ReverseMortgageAssumptions;
};

function buildYear(input: BuildYearInput): ReverseMortgageYear {
  const cappedSettlementDebt = Math.min(
    input.uncappedDebt,
    Math.max(0, input.homeValue * input.assumptions.settlementDebtCapRate)
  );

  return {
    age: input.age,
    homeValue: input.homeValue,
    initialDrawdown: input.initialDrawdown,
    scheduledDrawdown: input.scheduledDrawdown,
    cashProceedsToSavings: input.cashProceedsToSavings,
    existingMortgagePayoff: input.existingMortgagePayoff,
    fees: input.fees,
    repayment: input.repayment,
    annualInterest: input.annualInterest,
    uncappedDebt: input.uncappedDebt,
    cappedSettlementDebt,
    remainingHomeEquity: Math.max(0, input.homeValue - cappedSettlementDebt)
  };
}
