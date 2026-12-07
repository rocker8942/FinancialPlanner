import type { FinancialProfile, OptimizationResult } from '../types.js';
import type { ICountryConfig } from '../countryConfig.js';
import { auCountryConfig } from '../countries/au/index.js';
import { calculateFinancialPlanModular } from './financialPlanOrchestrator.js';
import { calculateTotalAvailableResources, hasMeaningfulIncomeStreams, calculateAverageAnnualIncome } from './lifetimeIncomeCalculator.js';
import { calculateReverseMortgageProjection } from './reverseMortgageCalculator.js';

/**
 * Optimize expenses using binary search to reach zero net worth at death
 */
export function optimizeExpenseToZeroNetWorth(
  profile: FinancialProfile,
  maxIterations: number = 50,
  tolerance: number = 0.01,
  countryConfig: ICountryConfig = auCountryConfig
): OptimizationResult {
  if (profile.deathAge <= profile.currentAge) {
    const plan = calculateFinancialPlanModular(profile, countryConfig);
    const feasible = satisfiesWorkingCashFlow(profile, plan);
    return {
      feasible,
      optimalExpense: feasible ? profile.expenses : 0,
      finalWealth: getOptimizationWealth(plan),
      iterations: 0,
      converged: false,
      limitingFactor: feasible ? 'search-bounds' : 'working-cash-flow'
    };
  }

  const searchBounds = calculateOptimizationBounds(profile, countryConfig);
  return performBinarySearchOptimization(
    profile,
    searchBounds.low,
    searchBounds.high,
    maxIterations,
    tolerance,
    countryConfig
  );
}

/**
 * Calculate appropriate bounds for binary search optimization
 */
function calculateOptimizationBounds(
  profile: FinancialProfile,
  countryConfig: ICountryConfig
): { low: number; high: number } {
  const years = profile.deathAge - profile.currentAge;
  const totalAvailableResources = calculateAvailableResourcesForOptimization(profile, countryConfig);

  const base = countryConfig.defaults.currencyBaseAmount;

  // Handle case with very limited resources
  if (totalAvailableResources <= 0) {
    return { low: 0, high: 0 };
  }

  // Special case: if total available is very small (less than half a base year of expenses)
  if (totalAvailableResources < base * 0.5) {
    const simpleAverage = Math.max(0, totalAvailableResources / years);
    return { low: 0, high: simpleAverage * 1.5 };
  }

  // Check for meaningful income streams
  const reverseMortgageCashFlow = calculateReverseMortgageCashFlow(profile);
  if (!hasMeaningfulIncomeStreams(profile, countryConfig) && reverseMortgageCashFlow <= 0) {
    // Very conservative bounds for limited income scenarios
    const conservativeHigh = Math.min(totalAvailableResources / years * 0.8, base * 1.5);
    return { low: 0, high: conservativeHigh };
  }

  // Calculate reasonable bounds based on available resources and income
  const averageAnnualIncome = calculateAverageAnnualIncome(profile, countryConfig);

  // Calculate a reasonable upper bound that prevents unrealistic scenarios
  let upperBound = Math.max(averageAnnualIncome * 1.5, base); // At least 1 base year or 1.5x average annual income

  // A reverse mortgage is a cashflow source even when the household has no
  // salary, pension, or liquid assets. Include that flow in the search range;
  // otherwise the no-income fallback above can cap the result at a tiny value.
  if (reverseMortgageCashFlow > 0) {
    upperBound = Math.max(upperBound, totalAvailableResources / Math.max(1, years) * 1.5);
  }

  // If there are significant assets, allow higher spending by drawing down assets.
  // Use working years (not total years) and a 3x multiplier to account for investment returns
  // that allow sustainable withdrawal rates well above simple assets/years.
  if (totalAvailableResources > averageAnnualIncome * 5) {
    const workingYears = Math.max(1, profile.retireAge - profile.currentAge);
    const currentLiquidAssets = Math.max(0, profile.savings - profile.mortgageBalance + profile.superannuationBalance);
    upperBound = Math.max(upperBound, currentLiquidAssets / workingYears * 3);
  }

  // Remove the hard income cap - let the optimization algorithm find the true optimal expense
  // The debt serviceability constraints in the binary search will provide appropriate limits
  // Income caps were preventing the algorithm from truly optimizing for zero net worth at death

  return {
    low: 0,
    high: upperBound
  };
}

/**
 * Perform binary search to find optimal expense
 */
function performBinarySearchOptimization(
  profile: FinancialProfile,
  initialLow: number,
  initialHigh: number,
  maxIterations: number,
  tolerance: number,
  countryConfig: ICountryConfig
): OptimizationResult {
  let low = initialLow;
  let high = initialHigh;
  let iterations = 0;
  let limitingFactor: OptimizationResult['limitingFactor'] = 'search-bounds';
  const evaluate = (expense: number) => {
    const plan = calculateFinancialPlanModular({ ...profile, expenses: expense }, countryConfig);
    const finalWealth = getOptimizationWealth(plan);
    return { expense, finalWealth, feasible: isFinite(finalWealth) && satisfiesWorkingCashFlow(profile, plan) };
  };
  const zero = evaluate(0);
  let best = zero.feasible ? zero : undefined;
  let reachedTarget = false;

  while (iterations < maxIterations && high > low) {
    iterations++;
    const candidate = evaluate((low + high) / 2);
    if (candidate.feasible && (!best || Math.abs(candidate.finalWealth) < Math.abs(best.finalWealth))) {
      best = candidate;
    }
    if (!candidate.feasible) {
      high = candidate.expense;
      limitingFactor = 'working-cash-flow';
    } else if (candidate.finalWealth > tolerance) {
      low = candidate.expense;
    } else if (candidate.finalWealth < -tolerance) {
      high = candidate.expense;
      limitingFactor = undefined;
    } else {
      reachedTarget = true;
      limitingFactor = undefined;
      break;
    }
    if (high - low < tolerance) break;
  }

  let recommendation = best ? evaluate(Math.round(best.expense)) : zero;
  if (!recommendation.feasible && best) {
    limitingFactor = 'working-cash-flow';
    recommendation = evaluate(Math.floor(best.expense));
    if (!recommendation.feasible) recommendation = zero;
  }

  return {
    feasible: recommendation.feasible,
    optimalExpense: recommendation.expense,
    finalWealth: recommendation.finalWealth,
    iterations,
    converged: reachedTarget || (iterations > 0 && high - low < tolerance),
    limitingFactor: recommendation.feasible ? limitingFactor : 'working-cash-flow'
  };
}

function satisfiesWorkingCashFlow(
  profile: FinancialProfile,
  plan: ReturnType<typeof calculateFinancialPlanModular>
): boolean {
  const currentLiquidAssets = Math.max(0, profile.savings - profile.mortgageBalance + profile.superannuationBalance);
  const overdraftTolerance = Math.max(currentLiquidAssets * 0.02, 1000);
  return plan.projection.filter(year => year.age <= profile.retireAge).every(year => {
    const savings = isFinite(year.rawSavings) ? year.rawSavings : 0;
    const superannuation = isFinite(year.superannuationBalance) ? year.superannuationBalance : 0;
    // A house purchase may reduce cash while adding property equity.
    const propertyEquity = isFinite(year.propertyAssets) && isFinite(year.mortgageBalance)
      ? Math.max(0, year.propertyAssets - year.mortgageBalance)
      : 0;
    return savings + superannuation + propertyEquity >= -overdraftTolerance;
  });
}

export function calculateAvailableResourcesForOptimization(
  profile: FinancialProfile,
  countryConfig: ICountryConfig
): number {
  const baseResources = calculateTotalAvailableResources(profile, countryConfig);
  const plan = profile.reverseMortgagePlan;

  if (!plan?.enabled || !profile.isHomeowner || (profile.primaryHomeValue ?? 0) <= 0) {
    // Property remains in the estate but is not spendable cash during the plan.
    return Math.max(0, baseResources);
  }

  const projection = calculateReverseMortgageProjection({
    currentAge: profile.currentAge,
    deathAge: profile.deathAge,
    homeValue: profile.primaryHomeValue ?? 0,
    propertyGrowthRate: profile.propertyGrowthRate,
    existingMortgageBalance: profile.mortgageBalance,
    plan
  });
  return Math.max(0, baseResources + calculateReverseMortgageCashFlow(profile, projection.years));
}

function calculateReverseMortgageCashFlow(
  profile: FinancialProfile,
  projectedYears?: ReturnType<typeof calculateReverseMortgageProjection>['years']
): number {
  const plan = profile.reverseMortgagePlan;
  if (!plan?.enabled || !profile.isHomeowner || (profile.primaryHomeValue ?? 0) <= 0) {
    return 0;
  }

  const years = projectedYears ?? calculateReverseMortgageProjection({
    currentAge: profile.currentAge,
    deathAge: profile.deathAge,
    homeValue: profile.primaryHomeValue ?? 0,
    propertyGrowthRate: profile.propertyGrowthRate,
    existingMortgageBalance: profile.mortgageBalance,
    plan
  }).years;

  return years.reduce(
    (total, year) => total + year.cashProceedsToSavings - year.repayment,
    0
  );
}

function getOptimizationWealth(
  plan: ReturnType<typeof calculateFinancialPlanModular>
): number {
  if (isFinite(plan.finalNetSavings)) return plan.finalNetSavings;
  if (isFinite(plan.finalWealth)) return plan.finalWealth;
  return plan.projection.length > 0 ? plan.projection[plan.projection.length - 1].rawSavings : 0;
}

/**
 * Quick validation check - can the proposed expense be supported?
 */
export function canSupportExpenseLevel(
  profile: FinancialProfile,
  proposedExpense: number,
  countryConfig: ICountryConfig = auCountryConfig
): boolean {
  const testProfile = { ...profile, expenses: proposedExpense };
  const plan = calculateFinancialPlanModular(testProfile, countryConfig);

  // Check if assets go negative at any point
  const minWealth = Math.min(...plan.projection.map(y => y.savings));

  return minWealth >= 0;
}

/**
 * Return the legacy numeric expense estimate at the target age.
 * Zero can mean the age is outside the horizon or no feasible expense was found.
 */
export function getExpenseForAssetDepletionAge(
  profile: FinancialProfile,
  targetDepletionAge: number,
  maxIterations: number = 30
): number {
  if (targetDepletionAge <= profile.currentAge || targetDepletionAge > profile.deathAge) {
    return 0;
  }

  // Create a modified profile with earlier death age
  const modifiedProfile = { ...profile, deathAge: targetDepletionAge };

  const result = optimizeExpenseToZeroNetWorth(modifiedProfile, maxIterations);
  return result.feasible ? result.optimalExpense : 0;
}
