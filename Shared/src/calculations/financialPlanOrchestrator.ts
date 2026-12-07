import type { FinancialProfile, YearlyWealth, FinancialPlanResult, LifeEvent, AssetState, ReverseMortgageYear } from '../types.js';
import type { ICountryConfig } from '../countryConfig.js';
import { auCountryConfig } from '../countries/au/index.js';
import { applyAssetGrowth, calculateNetFinancialAssets } from './assetGrowthCalculator.js';
import { calculateIncomeComponents } from './incomeCalculator.js';
import { processExpensesAndCashFlow, calculateCpiAdjustedExpenses } from './expenseProcessor.js';
import { calculateReverseMortgageProjection } from './reverseMortgageCalculator.js';

/**
 * Calculate complete financial plan using modular calculators
 * This is the new orchestrator version of calculateFinancialPlan
 */
export function calculateFinancialPlanModular(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig
): FinancialPlanResult {
  const projection: YearlyWealth[] = [];

  // Initialize asset state
  let assetState: AssetState = {
    propertyAssets: profile.propertyAssets,
    primaryHomeAssets: profile.isHomeowner ? (profile.primaryHomeValue ?? 0) : 0,
    savings: profile.savings,
    mortgageBalance: profile.mortgageBalance,
    superannuationBalance: profile.superannuationBalance,
    partnerSuperBalance: profile.partnerSuperBalance ?? 0
  };

  // Track homeowner status (may change mid-plan if house purchase is planned)
  let effectiveIsHomeowner = profile.isHomeowner;
  let reverseMortgageProjection: readonly ReverseMortgageYear[] | undefined;

  // Process each year from current age to death age
  for (let age = profile.currentAge; age <= profile.deathAge; age++) {
    const isFirstYear = age === profile.currentAge;
    const yearsFromStart = age - profile.currentAge;

    // Apply asset growth (except for first year)
    assetState = applyAssetGrowth(assetState, profile, isFirstYear);

    // Apply house purchase at the specified age
    let housePurchaseOccurred = false;
    const plan = profile.housePurchasePlan;
    if (plan?.enabled && age === plan.purchaseAge) {
      const downPayment = plan.purchasePrice * (plan.downPaymentPercent / 100);
      assetState = {
        ...assetState,
        savings: assetState.savings - downPayment,
        propertyAssets: assetState.propertyAssets,
        primaryHomeAssets: (assetState.primaryHomeAssets ?? 0) + plan.purchasePrice,
        mortgageBalance: assetState.mortgageBalance + (plan.purchasePrice - downPayment)
      };
      effectiveIsHomeowner = true;
      housePurchaseOccurred = true;
    }

    const reverseMortgageYear = profile.reverseMortgagePlan?.enabled
      ? getReverseMortgageYear(
          profile,
          age,
          assetState,
          effectiveIsHomeowner,
          reverseMortgageProjection
        )
      : undefined;
    if (reverseMortgageYear?.projection !== undefined) {
      reverseMortgageProjection = reverseMortgageYear.projection;
    }
    if (reverseMortgageYear?.year !== undefined) {
      assetState = applyReverseMortgageYear(assetState, reverseMortgageYear.year);
    }

    // Build effective profile for this year (isHomeowner may have changed)
    const effectiveProfile = effectiveIsHomeowner !== profile.isHomeowner
      ? { ...profile, isHomeowner: effectiveIsHomeowner }
      : profile;

    // Calculate CPI-adjusted expenses for this year
    const cpiAdjustedExpenses = calculateCpiAdjustedExpenses(
      profile.expenses,
      profile.cpiGrowthRate,
      yearsFromStart
    );

    // Calculate income components and update super balance
    const incomeResult = calculateIncomeComponents(
      effectiveProfile,
      age,
      assetState,
      isFirstYear,
      countryConfig
    );

    // Update superannuation balances with contributions
    assetState.superannuationBalance = incomeResult.updatedSuperBalance;
    assetState.partnerSuperBalance = incomeResult.updatedPartnerSuperBalance;

    // Process expenses and cash flow (except for first year)
    const cashFlowResult = processExpensesAndCashFlow(
      profile,
      age,
      assetState,
      incomeResult.incomeComponents.spendableIncome,
      cpiAdjustedExpenses,
      isFirstYear,
      countryConfig
    );

    // Update asset state with cash flow changes
    assetState = cashFlowResult.updatedAssets;

    // Apply life events for this year
    const { updatedAssets: assetsAfterEvents, lifeEventImpact } = applyLifeEvents(
      assetState,
      age,
      profile.lifeEvents || [],
      countryConfig.defaults.superPreservationAge
    );
    assetState = assetsAfterEvents;

    // Calculate wealth metrics
    // Reverse-mortgage interest is capitalised into the liability. Keep it out
    // of financial assets and subtract the liability only when calculating net
    // wealth, so interest is not represented as a cash-asset expense.
    const netFinancialAsset = calculateNetFinancialAssets(assetState);
    const reverseMortgageDebt = assetState.reverseMortgageDebt ?? 0;
    const totalPropertyAssets = assetState.propertyAssets + (assetState.primaryHomeAssets ?? 0);
    const totalDebt = assetState.mortgageBalance + reverseMortgageDebt;
    const totalWealth = totalPropertyAssets + netFinancialAsset - reverseMortgageDebt;

    // Calculate inflation adjustments
    const inflationAdjustmentFactor = Math.pow(1 + profile.cpiGrowthRate, -yearsFromStart);

    // Create yearly wealth record
    const yearlyWealth: YearlyWealth = {
      age,
      wealth: totalWealth,
      propertyAssets: totalPropertyAssets,
      savings: netFinancialAsset,
      rawSavings: assetState.savings,
      superannuationBalance: assetState.superannuationBalance + assetState.partnerSuperBalance,
      mortgageBalance: assetState.mortgageBalance,
      totalDebt,
      inflationAdjustedWealth: totalWealth * inflationAdjustmentFactor,
      inflationAdjustedPropertyAssets: totalPropertyAssets * inflationAdjustmentFactor,
      inflationAdjustedSavings: netFinancialAsset * inflationAdjustmentFactor,
      pensionIncome: incomeResult.incomeComponents.totalPensionIncome,
      totalIncome: incomeResult.incomeComponents.displayTotalIncome,
      expenses: cpiAdjustedExpenses,
      spendableIncome: incomeResult.incomeComponents.spendableIncome,
      fundingShortfall: Math.max(0, -assetState.savings),
      lifeEventImpact,
      housePurchaseOccurred: housePurchaseOccurred || undefined,
      ...buildReverseMortgageYearlyFields(reverseMortgageYear?.year),
      // Internal tax tracking (not displayed in table)
      grossIncome: incomeResult.incomeComponents.displayTotalIncome,
      incomeTax: incomeResult.incomeComponents.taxBreakdown.incomeTax,
      medicareLevy: incomeResult.incomeComponents.taxBreakdown.medicareLevy,
      netIncome: incomeResult.incomeComponents.taxBreakdown.netIncome,
      superContributionsTax: incomeResult.incomeComponents.taxBreakdown.superContributionsTax
    };

    projection.push(yearlyWealth);
  }

  // Calculate final results
  const finalNetSavings = calculateNetFinancialAssets(assetState);
  const finalWealth = assetState.propertyAssets
    + (assetState.primaryHomeAssets ?? 0)
    + finalNetSavings
    - (assetState.reverseMortgageDebt ?? 0);

  // Calculate final inflation-adjusted wealth
  const finalYearsFromNow = profile.deathAge - profile.currentAge;
  const finalInflationAdjustmentFactor = Math.pow(1 + profile.cpiGrowthRate, -finalYearsFromNow);
  const finalInflationAdjustedWealth = finalWealth * finalInflationAdjustmentFactor;

  // Generate summary
  const summary = generateSummary(
    profile.retireAge,
    profile.deathAge,
    finalWealth,
    finalInflationAdjustedWealth,
    assetState.propertyAssets,
    finalNetSavings,
    countryConfig.defaults.currencySymbol
  );

  return {
    projection,
    finalWealth,
    finalNetSavings,
    summary
  };
}

/**
 * Apply life events (lump sum income/expense) for a given year
 */
function applyLifeEvents(
  assetState: AssetState,
  age: number,
  lifeEvents: LifeEvent[],
  superAccessAge: number = 60
): { updatedAssets: AssetState; lifeEventImpact: number } {
  const eventsThisYear = lifeEvents.filter(e => e.age === age);
  if (eventsThisYear.length === 0) {
    return { updatedAssets: assetState, lifeEventImpact: 0 };
  }

  const updatedAssets = { ...assetState };
  let lifeEventImpact = 0;

  for (const event of eventsThisYear) {
    if (event.type === 'income') {
      updatedAssets.savings += event.amount;
      lifeEventImpact += event.amount;
    } else {
      // Deduct from savings first
      const fromSavings = Math.min(event.amount, Math.max(0, updatedAssets.savings));
      let remaining = event.amount - fromSavings;
      updatedAssets.savings -= fromSavings;

      // Then from super if accessible (preservation age varies by locale)
      if (remaining > 0 && age >= superAccessAge && updatedAssets.superannuationBalance > 0) {
        const fromSuper = Math.min(remaining, updatedAssets.superannuationBalance);
        updatedAssets.superannuationBalance -= fromSuper;
        remaining -= fromSuper;
      }

      // Any remainder tracked as negative savings (debt)
      if (remaining > 0) {
        updatedAssets.savings -= remaining;
      }

      lifeEventImpact -= event.amount;
    }
  }

  return { updatedAssets, lifeEventImpact };
}

/**
 * Generate summary text for financial plan results
 */
function generateSummary(
  retireAge: number,
  deathAge: number,
  finalWealth: number,
  finalInflationAdjustedWealth: number,
  propertyAssets: number,
  netSavings: number,
  currencySymbol: string = '$'
): string {
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return `Retiring at age ${retireAge}, with projected net wealth of ${currencySymbol}${fmt(finalWealth)} at age ${deathAge} ` +
    `(${currencySymbol}${fmt(finalInflationAdjustedWealth)} in today's purchasing power). ` +
    `Property assets: ${currencySymbol}${fmt(propertyAssets)}, Savings: ${currencySymbol}${fmt(netSavings)}.`;
}

type ReverseMortgageYearLookup = {
  readonly projection?: readonly ReverseMortgageYear[];
  readonly year?: ReverseMortgageYear;
};

function getReverseMortgageYear(
  profile: FinancialProfile,
  age: number,
  assetState: AssetState,
  effectiveIsHomeowner: boolean,
  projection: readonly ReverseMortgageYear[] | undefined
): ReverseMortgageYearLookup {
  if (!effectiveIsHomeowner) {
    return {};
  }

  const reverseMortgagePlan = profile.reverseMortgagePlan;
  if (reverseMortgagePlan === undefined) {
    return {};
  }

  if (age < reverseMortgagePlan.startAge) {
    return {};
  }

  const activeProjection = projection ?? calculateReverseMortgageProjection({
    currentAge: age,
    deathAge: profile.deathAge,
    homeValue: assetState.primaryHomeAssets ?? 0,
    propertyGrowthRate: profile.propertyGrowthRate,
    existingMortgageBalance: assetState.mortgageBalance,
    plan: reverseMortgagePlan
  }).years;

  return {
    projection: activeProjection,
    year: activeProjection.find(year => year.age === age)
  };
}

function applyReverseMortgageYear(
  assetState: AssetState,
  reverseMortgageYear: ReverseMortgageYear
): AssetState {
  const mortgagePayoff = Math.min(
    assetState.mortgageBalance,
    reverseMortgageYear.existingMortgagePayoff
  );

  return {
    ...assetState,
    savings: assetState.savings
      + reverseMortgageYear.cashProceedsToSavings
      - reverseMortgageYear.repayment,
    mortgageBalance: assetState.mortgageBalance - mortgagePayoff,
    // The full compounding balance is the debt carried by the borrower. The
    // capped settlement amount is a separate non-recourse/settlement metric.
    reverseMortgageDebt: reverseMortgageYear.uncappedDebt
  };
}

type ReverseMortgageYearlyFields = Pick<
  YearlyWealth,
  | 'reverseMortgageInitialDrawdown'
  | 'reverseMortgageScheduledDrawdown'
  | 'reverseMortgageCashProceedsToSavings'
  | 'reverseMortgageExistingMortgagePayoff'
  | 'reverseMortgageFees'
  | 'reverseMortgageRepayment'
  | 'reverseMortgageInterest'
  | 'reverseMortgageUncappedDebt'
  | 'reverseMortgageCappedSettlementDebt'
  | 'reverseMortgageRemainingHomeEquity'
>;

function buildReverseMortgageYearlyFields(
  reverseMortgageYear: ReverseMortgageYear | undefined
): ReverseMortgageYearlyFields {
  if (reverseMortgageYear === undefined) {
    return {};
  }

  return {
    reverseMortgageInitialDrawdown: reverseMortgageYear.initialDrawdown,
    reverseMortgageScheduledDrawdown: reverseMortgageYear.scheduledDrawdown,
    reverseMortgageCashProceedsToSavings: reverseMortgageYear.cashProceedsToSavings,
    reverseMortgageExistingMortgagePayoff: reverseMortgageYear.existingMortgagePayoff,
    reverseMortgageFees: reverseMortgageYear.fees,
    reverseMortgageRepayment: reverseMortgageYear.repayment,
    reverseMortgageInterest: reverseMortgageYear.annualInterest,
    reverseMortgageUncappedDebt: reverseMortgageYear.uncappedDebt,
    reverseMortgageCappedSettlementDebt: reverseMortgageYear.cappedSettlementDebt,
    reverseMortgageRemainingHomeEquity: reverseMortgageYear.remainingHomeEquity
  };
}
