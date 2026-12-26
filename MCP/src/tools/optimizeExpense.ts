import type { FinancialProfile } from 'shared-calculations';
import { optimizeExpenseToZeroNetWorth, calculateExpenseToZeroNetWorthModular } from 'shared-calculations';

/**
 * Report an expense recommendation only when it passes the working cash-flow constraint.
 */
export function optimizeExpense(profile: FinancialProfile) {
  const result = optimizeExpenseToZeroNetWorth(profile);
  const search = {
    limitingFactor: result.limitingFactor ?? null,
    optimizationIterations: result.iterations
  };
  if (!result.feasible) return { ...search, feasible: false as const };

  return {
    ...search,
    feasible: true as const,
    optimalAnnualExpense: result.optimalExpense,
    optimalMonthlyExpense: Math.round(result.optimalExpense / 12),
    quickEstimate: findOptimalExpense(profile),
    finalWealthAtDeath: result.finalWealth,
    converged: result.converged
  };
}

/**
 * Legacy numeric estimate. Zero can mean no estimate is available.
 */
export function findOptimalExpense(profile: FinancialProfile): number {
  return calculateExpenseToZeroNetWorthModular(profile);
}
