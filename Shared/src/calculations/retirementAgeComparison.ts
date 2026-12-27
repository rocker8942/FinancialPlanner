import type { FinancialProfile, YearlyWealth } from '../types.js';
import type { ICountryConfig } from '../countryConfig.js';
import { auCountryConfig } from '../countries/au/index.js';
import { calculateFinancialPlanModular } from './financialPlanOrchestrator.js';

/**
 * Guided comparison of retiring at two ages.
 *
 * Each option re-runs the shared projection with the household exactly as entered and only
 * `retireAge` changed. The caller's profile is read, never mutated, and nothing here touches
 * saved plans.
 */

/** The two ages the planner compares by default. */
export const DEFAULT_RETIREMENT_COMPARISON_AGES: readonly [number, number] = [62, 65];
/** Rate shocks for the labelled stress tests, as decimals. */
export const DEFAULT_MORTGAGE_RATE_INCREASE = 0.02;
export const DEFAULT_INVESTMENT_RETURN_DECREASE = 0.02;
/** Closing deficits below half a dollar are rounding residue, not a shortfall. */
const SHORTFALL_THRESHOLD = 0.5;
/** Decimal places kept when a shock moves a rate, so labels never show floating-point dust. */
const RATE_PRECISION = 1e6;

export type RetirementAgeOutcomeStatus =
  | 'projected'
  | 'age-past'
  | 'horizon-too-short'
  | 'invalid-input';

export type RetirementStressTestId = 'base' | 'higher-mortgage-rate' | 'lower-investment-returns';

export interface CashShortfall {
  /** Age at the close of which the plan first carries a cash deficit. */
  readonly age: number;
  /** Years from the current age to that year. */
  readonly yearsFromNow: number;
  /** Deficit at the close of that year, in that year's dollars. */
  readonly amount: number;
  /** The same deficit deflated at the plan's CPI rate. */
  readonly amountToday: number;
}

export interface RetirementAgeOutcome {
  readonly retirementAge: number;
  readonly status: RetirementAgeOutcomeStatus;
  /** Plan end age the option was assessed against. */
  readonly planEndAge: number;
  /** Whole years from the retirement age to the plan end age; null unless projected. */
  readonly retirementYearsInPlan: number | null;
  /** Ordinary home-loan balance at the close of the retirement year; null unless projected. */
  readonly mortgageDebtAtRetirement: number | null;
  /** The same balance deflated at the plan's CPI rate; null unless projected. */
  readonly mortgageDebtAtRetirementToday: number | null;
  /** Reverse-mortgage debt at the same point, or 0 without a reverse mortgage; null unless projected. */
  readonly reverseMortgageDebtAtRetirement: number | null;
  /** The same reverse-mortgage debt deflated at the plan's CPI rate; null unless projected. */
  readonly reverseMortgageDebtAtRetirementToday: number | null;
  /** First year the plan closes with a cash deficit; null when none is projected through the plan end. */
  readonly firstShortfall: CashShortfall | null;
  /** First year with any pension income; null when the plan projects none. */
  readonly firstPensionAge: number | null;
}

export interface RateChange {
  readonly from: number;
  readonly to: number;
}

export interface RetirementStressTest {
  readonly id: RetirementStressTestId;
  /** False when the plan has nothing the test can worsen. Outcomes then match the base case. */
  readonly applicable: boolean;
  /** Rate changes the test applies; null when the test leaves that rate alone. */
  readonly mortgageRate: RateChange | null;
  readonly savingsGrowthRate: RateChange | null;
  readonly superannuationRate: RateChange | null;
  /** One outcome per compared age, in ascending age order. */
  readonly outcomes: readonly RetirementAgeOutcome[];
}

export interface RetirementAgeComparison {
  /** Compared ages in ascending order. */
  readonly retirementAges: readonly number[];
  readonly currentAge: number;
  /** Retirement age in the plan as entered. */
  readonly planRetireAge: number;
  readonly planEndAge: number;
  /** The plan holds a mortgage now or plans a purchase that creates one. */
  readonly hasMortgage: boolean;
  /** Every number the projection needs is present. */
  readonly inputValid: boolean;
  /** The base case first, then each stress test. */
  readonly stressTests: readonly RetirementStressTest[];
}

export interface RetirementAgeComparisonOptions {
  /** Ages to compare. Defaults to {@link DEFAULT_RETIREMENT_COMPARISON_AGES}. */
  readonly retirementAges?: readonly number[];
  /** Points added to the mortgage rate for the higher-interest test. Defaults to 0.02. */
  readonly mortgageRateIncrease?: number;
  /** Points removed from savings and super growth for the lower-returns test. Defaults to 0.02. */
  readonly investmentReturnDecrease?: number;
}

/**
 * First year a projection closes with a cash deficit, deflated to today's money.
 * Shared with the Compare plans panel so both report the same year and amount.
 */
export function findFirstCashShortfall(
  projection: readonly Pick<YearlyWealth, 'age' | 'fundingShortfall'>[],
  profile: Pick<FinancialProfile, 'currentAge' | 'cpiGrowthRate'>
): CashShortfall | null {
  const first = projection.find(row => (row.fundingShortfall ?? 0) >= SHORTFALL_THRESHOLD);
  if (!first) return null;
  const yearsFromNow = first.age - profile.currentAge;
  const amount = first.fundingShortfall ?? 0;
  return { age: first.age, yearsFromNow, amount, amountToday: amount / (1 + profile.cpiGrowthRate) ** yearsFromNow };
}

const requiredNumbers: readonly (keyof FinancialProfile)[] = [
  'propertyAssets', 'savings', 'mortgageBalance', 'superannuationBalance',
  'mortgageRate', 'superannuationRate', 'savingsGrowthRate', 'propertyGrowthRate',
  'propertyRentalYield', 'cpiGrowthRate',
  'salary', 'partnerSalary', 'expenses',
  'currentAge', 'retireAge', 'deathAge', 'partnerAge', 'partnerRetireAge'
];

function hasCompleteNumbers(profile: FinancialProfile): boolean {
  const complete = requiredNumbers.every(key => {
    const value = profile[key];
    return typeof value === 'number' && Number.isFinite(value);
  });
  return complete && 1 + profile.cpiGrowthRate > 0;
}

function planHasMortgage(profile: FinancialProfile): boolean {
  if (profile.mortgageBalance > 0) return true;
  const plan = profile.housePurchasePlan;
  return plan?.enabled === true && plan.downPaymentPercent < 100;
}

function notProjected(
  retirementAge: number,
  profile: FinancialProfile,
  status: Exclude<RetirementAgeOutcomeStatus, 'projected'>
): RetirementAgeOutcome {
  return {
    retirementAge,
    status,
    planEndAge: profile.deathAge,
    retirementYearsInPlan: null,
    mortgageDebtAtRetirement: null,
    mortgageDebtAtRetirementToday: null,
    reverseMortgageDebtAtRetirement: null,
    reverseMortgageDebtAtRetirementToday: null,
    firstShortfall: null,
    firstPensionAge: null
  };
}

function projectOutcome(
  profile: FinancialProfile,
  retirementAge: number,
  countryConfig: ICountryConfig,
  inputValid: boolean
): RetirementAgeOutcome {
  if (!inputValid) return notProjected(retirementAge, profile, 'invalid-input');
  // An age already behind the household is not a choice any more. The model would read it as
  // "pay already stopped", which is not the decision the visitor is making.
  if (retirementAge < profile.currentAge) return notProjected(retirementAge, profile, 'age-past');
  // The projection stops at the plan end age, so it never reaches this retirement.
  if (profile.deathAge < retirementAge) return notProjected(retirementAge, profile, 'horizon-too-short');

  // A fresh object per option: the orchestrator only reads the profile, so the entered plan stays as it is.
  const option = { ...profile, retireAge: retirementAge };
  const { projection } = calculateFinancialPlanModular(option, countryConfig);
  const retirementYear = projection.find(row => row.age === retirementAge);
  const mortgageDebt = retirementYear?.mortgageBalance ?? 0;
  const reverseMortgageDebt = retirementYear
    ? Math.max(0, retirementYear.totalDebt - retirementYear.mortgageBalance)
    : 0;
  const todayFactor = (1 + profile.cpiGrowthRate) ** (retirementAge - profile.currentAge);
  return {
    retirementAge,
    status: 'projected',
    planEndAge: profile.deathAge,
    retirementYearsInPlan: profile.deathAge - retirementAge,
    mortgageDebtAtRetirement: mortgageDebt,
    mortgageDebtAtRetirementToday: mortgageDebt / todayFactor,
    reverseMortgageDebtAtRetirement: reverseMortgageDebt,
    reverseMortgageDebtAtRetirementToday: reverseMortgageDebt / todayFactor,
    firstShortfall: findFirstCashShortfall(projection, profile),
    firstPensionAge: projection.find(row => row.pensionIncome > 0)?.age ?? null
  };
}

interface StressVariant {
  readonly id: RetirementStressTestId;
  /** False when the plan has nothing the test can worsen. */
  readonly applicable: boolean;
  readonly profile: FinancialProfile;
  readonly mortgageRate: RateChange | null;
  readonly savingsGrowthRate: RateChange | null;
  readonly superannuationRate: RateChange | null;
}

/** Move a rate by a shock, keeping it inside the 0 to 100 percent range the planner accepts. */
function shiftRate(rate: number, change: number): number {
  return Math.min(1, Math.max(0, Math.round((rate + change) * RATE_PRECISION) / RATE_PRECISION));
}

function buildStressVariants(
  profile: FinancialProfile,
  hasMortgage: boolean,
  mortgageRateIncrease: number,
  investmentReturnDecrease: number
): StressVariant[] {
  const mortgageRate = shiftRate(profile.mortgageRate, mortgageRateIncrease);
  const savingsGrowthRate = shiftRate(profile.savingsGrowthRate, -investmentReturnDecrease);
  const superannuationRate = shiftRate(profile.superannuationRate, -investmentReturnDecrease);
  return [
    { id: 'base', applicable: true, profile, mortgageRate: null, savingsGrowthRate: null, superannuationRate: null },
    {
      id: 'higher-mortgage-rate',
      // Without a mortgage now or a planned purchase, re-pricing the loan changes nothing.
      applicable: hasMortgage,
      profile: { ...profile, mortgageRate },
      mortgageRate: { from: profile.mortgageRate, to: mortgageRate },
      savingsGrowthRate: null,
      superannuationRate: null
    },
    {
      id: 'lower-investment-returns',
      applicable: true,
      profile: { ...profile, savingsGrowthRate, superannuationRate },
      mortgageRate: null,
      savingsGrowthRate: { from: profile.savingsGrowthRate, to: savingsGrowthRate },
      superannuationRate: { from: profile.superannuationRate, to: superannuationRate }
    }
  ];
}

/**
 * Project the household as entered at two retirement ages, then again under each stress test.
 */
export function compareRetirementAges(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig,
  options: RetirementAgeComparisonOptions = {}
): RetirementAgeComparison {
  const retirementAges = [...(options.retirementAges ?? DEFAULT_RETIREMENT_COMPARISON_AGES)]
    .sort((a, b) => a - b);
  const inputValid = hasCompleteNumbers(profile);
  const hasMortgage = planHasMortgage(profile);
  const variants = buildStressVariants(
    profile,
    hasMortgage,
    options.mortgageRateIncrease ?? DEFAULT_MORTGAGE_RATE_INCREASE,
    options.investmentReturnDecrease ?? DEFAULT_INVESTMENT_RETURN_DECREASE
  );

  return {
    retirementAges,
    currentAge: profile.currentAge,
    planRetireAge: profile.retireAge,
    planEndAge: profile.deathAge,
    hasMortgage,
    inputValid,
    stressTests: variants.map(variant => ({
      id: variant.id,
      applicable: variant.applicable,
      mortgageRate: variant.mortgageRate,
      savingsGrowthRate: variant.savingsGrowthRate,
      superannuationRate: variant.superannuationRate,
      outcomes: retirementAges.map(age => projectOutcome(variant.profile, age, countryConfig, inputValid))
    }))
  };
}
