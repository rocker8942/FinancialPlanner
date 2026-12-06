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
  const years = profile.deathAge - profile.currentAge;

  // Handle edge cases
  if (years < 1) {
    return {
      optimalExpense: profile.expenses,
      finalWealth: 0,
      iterations: 0,
      converged: false
    };
  }

  // Calculate bounds for binary search
  const searchBounds = calculateOptimizationBounds(profile, countryConfig);

  if (searchBounds.low >= searchBounds.high) {
    return {
      optimalExpense: searchBounds.low,
      finalWealth: 0,
      iterations: 0,
      converged: false
    };
  }

  // Perform binary search optimization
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
  let optimalExpense = 0;
  let optimalFinalWealth = Infinity;

  for (let i = 0; i < maxIterations; i++) {
    iterations = i + 1;
    const mid = (low + high) / 2;

    // Test this expense level
    const testProfile = { ...profile, expenses: mid };
    const plan = calculateFinancialPlanModular(testProfile, countryConfig);

    // Guard against NaN from missing profile fields (e.g. undefined superannuationRate)
    const finalNetWorth = getOptimizationWealth(plan);

    // Check cash flow sustainability during working years using actual simulation results.
    // For house purchase scenarios, raw savings can go deeply negative after the down payment
    // but the person holds the home as an asset. Use total net wealth (savings + super + property equity)
    // to assess sustainability — not raw savings alone.
    const workingYears = plan.projection.filter(y => y.age <= profile.retireAge);
    const currentLiquidAssets = Math.max(0, profile.savings - profile.mortgageBalance + profile.superannuationBalance);
    // Guard each field against NaN individually — superannuationBalance can be NaN in edge cases
    // (e.g. KR NPS calculation with near-zero income). Treating NaN super as 0 keeps the
    // liquid-savings check correct while not poisoning the total.
    const minWorkingAssets = workingYears.length > 0
      ? Math.min(...workingYears.map(y => {
          const raw = isFinite(y.rawSavings) ? y.rawSavings : 0;
          const sup = isFinite(y.superannuationBalance) ? y.superannuationBalance : 0;
          const propEquity = isFinite(y.propertyAssets) && isFinite(y.mortgageBalance)
            ? Math.max(0, y.propertyAssets - y.mortgageBalance)
            : 0;
          return raw + sup + propEquity;
        }))
      : 0;
    const overdraftTolerance = Math.max(currentLiquidAssets * 0.02, 1000);
    const isCashFlowSustainable = minWorkingAssets >= -overdraftTolerance;

    // Track the result closest to zero net worth, but only if cash flow is sustainable
    if (isCashFlowSustainable && Math.abs(finalNetWorth) < Math.abs(optimalFinalWealth)) {
      optimalExpense = mid;
      optimalFinalWealth = finalNetWorth;
    }

    // Check convergence
    if (Math.abs(high - low) < tolerance) {
      break;
    }

    // Modified binary search logic that considers cash flow sustainability
    if (!isCashFlowSustainable) {
      // Cash flow not sustainable, reduce expense
      high = mid;
    } else if (finalNetWorth > tolerance) {
      // Cash flow sustainable and still have wealth left, can increase expense
      low = mid;
    } else if (finalNetWorth < -tolerance) {
      // Spending creates negative final wealth, reduce expense
      high = mid;
    } else {
      // Very close to zero net worth and sustainable - we found our target
      optimalExpense = mid;
      break;
    }
  }

  // If we couldn't find a sustainable solution, fall back to a conservative
  // estimate based on actual disposable income rather than the upper bound
  // (which may be inflated when starting assets are near zero).
  if (optimalExpense === 0) {
    // Use the low end of the search — it's the last value that didn't make
    // things worse, so it's a safer starting point than the upper bound.
    optimalExpense = low > 0 ? low : initialHigh * 0.1;
    const fallbackPlan = calculateFinancialPlanModular({ ...profile, expenses: optimalExpense }, countryConfig);
    optimalFinalWealth = getOptimizationWealth(fallbackPlan);
  }

  // Fallback validation and final safety check
  const result = validateOptimizationResult(profile, optimalExpense, optimalFinalWealth, countryConfig);

  return {
    optimalExpense: result.expense,
    finalWealth: result.finalWealth,
    iterations,
    converged: Math.abs(high - low) < tolerance
  };
}

/**
 * Validate and potentially adjust optimization result
 */
function validateOptimizationResult(
  profile: FinancialProfile,
  bestExpense: number,
  bestFinalWealth: number,
  countryConfig: ICountryConfig = auCountryConfig
): { expense: number; finalWealth: number } {
  const totalAvailableResources = calculateAvailableResourcesForOptimization(profile, countryConfig);
  const years = profile.deathAge - profile.currentAge;

  // If binary search resulted in 0 but we have income, use simple calculation
  if (bestExpense <= 0 && hasMeaningfulIncomeStreams(profile, countryConfig)) {
    const averageIncome = calculateAverageAnnualIncome(profile, countryConfig);
    // Use a conservative approach: spend average annual income but preserve some buffer
    const fallbackExpense = Math.min(averageIncome * 0.8, totalAvailableResources / years * 0.9);

    // Remove income cap from fallback - let optimization work properly

    return {
      expense: Math.max(0, Math.round(fallbackExpense)),
      finalWealth: 0 // Estimate
    };
  }

  const base = countryConfig.defaults.currencyBaseAmount;

  // Final sanity check: ensure the result is reasonable
  let finalExpense = Math.max(0, Math.round(bestExpense));

  // Additional validation: if we still have 0 but significant resources, return a minimum
  if (finalExpense === 0 && totalAvailableResources > base) {
    finalExpense = Math.round(totalAvailableResources / years * 0.5);
  }

  return {
    expense: finalExpense,
    finalWealth: bestFinalWealth
  };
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
 * Get expense level that would deplete assets at a specific age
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
  return result.optimalExpense;
}
