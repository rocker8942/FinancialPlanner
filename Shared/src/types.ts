/**
 * Core financial data types and interfaces
 * Extracted from financialPlan.ts for better organization
 */

// House purchase plan (for renters planning a future property purchase)
export interface HousePurchasePlan {
  enabled: boolean;
  purchaseAge: number;        // Age at which to buy
  purchasePrice: number;      // Total purchase price
  downPaymentPercent: number; // e.g., 20 for 20%
}

export type ReverseMortgageProductType = 'private' | 'heas';

// Optional Australian home-equity loan plan assumptions.
// Rates are decimals and money values are annual dollars.
export interface ReverseMortgagePlan {
  readonly enabled: boolean;
  /** Defaults to private for backwards-compatible saved profiles. */
  readonly productType?: ReverseMortgageProductType;
  readonly startAge: number;
  readonly initialDrawdown: number;
  readonly scheduledAnnualDrawdown: number;
  readonly drawdownGrowthRate: number;
  readonly annualInterestRate: number;
  readonly annualFee: number;
  readonly setupFee: number;
  readonly annualRepayment: number;
  readonly repaymentGrowthRate: number;
  readonly payOffExistingMortgage: boolean;
  /** HEAS-only: requested government payment per fortnight. */
  readonly governmentFortnightlyPayment?: number;
  /** HEAS-only: optional advance payment at the start age. */
  readonly governmentAdvancePayment?: number;
  /** HEAS-only: user-entered maximum loan amount. Zero means no cap supplied. */
  readonly governmentMaximumLoan?: number;
}

export interface ReverseMortgageAssumptions {
  readonly minimumBorrowerAge: number;
  readonly lvrAtMinimumAge: number;
  readonly lvrAnnualIncrease: number;
  readonly maximumLvr: number;
  readonly settlementDebtCapRate: number;
}

export type ReverseMortgageValidationErrorCode =
  | 'minimum-age'
  | 'assumption-minimum-age'
  | 'assumption-lvr-at-minimum-age'
  | 'assumption-lvr-annual-increase'
  | 'assumption-maximum-lvr'
  | 'assumption-settlement-debt-cap-rate'
  | 'home-value'
  | 'age-range'
  | 'lvr-exceeded';

export interface ReverseMortgageValidationResult {
  readonly isEligible: boolean;
  readonly errors: readonly ReverseMortgageValidationErrorCode[];
  readonly maximumInitialDebt: number;
  readonly maximumLvr: number;
}

export interface ReverseMortgageYear {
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
  readonly cappedSettlementDebt: number;
  readonly remainingHomeEquity: number;
}

export interface ReverseMortgageCalculationInput {
  readonly currentAge: number;
  readonly deathAge: number;
  readonly homeValue: number;
  readonly propertyGrowthRate: number;
  readonly existingMortgageBalance: number;
  readonly plan: ReverseMortgagePlan;
  readonly assumptions?: ReverseMortgageAssumptions;
}

export interface ReverseMortgageProjectionResult {
  readonly validation: ReverseMortgageValidationResult;
  readonly years: readonly ReverseMortgageYear[];
}

// Life event (lump sum income or expense at a specific age)
export interface LifeEvent {
  id: string;
  label: string;
  age: number;
  amount: number;
  type: 'expense' | 'income';
}

// Core financial profile interface
export interface FinancialProfile {
  // Assets
  propertyAssets: number;
  primaryHomeValue?: number;
  savings: number;
  mortgageBalance: number;
  superannuationBalance: number;
  partnerSuperBalance?: number;

  // Rates
  mortgageRate: number;
  superannuationRate: number;
  savingsGrowthRate: number;
  propertyGrowthRate: number;
  propertyRentalYield: number; // Net rental return after fees and tax
  cpiGrowthRate: number;

  // Income and expenses
  salary: number;
  partnerSalary: number;
  expenses: number;

  // Demographics
  currentAge: number;
  retireAge: number;
  deathAge: number;
  partnerAge: number; // Partner's current age
  partnerRetireAge: number; // Partner's desired retirement age
  relationshipStatus: 'single' | 'couple';
  isHomeowner: boolean;

  lifeEvents?: LifeEvent[];
  housePurchasePlan?: HousePurchasePlan;
  reverseMortgagePlan?: ReverseMortgagePlan;
  userNpsContributionYears?: number;
  partnerNpsContributionYears?: number;
}

// Yearly wealth projection data
export interface YearlyWealth {
  age: number;
  wealth: number;
  propertyAssets: number;
  savings: number;
  rawSavings: number; // Just the savings amount without super or mortgage
  superannuationBalance: number;
  mortgageBalance: number;
  totalDebt: number; // Ordinary mortgage plus reverse-mortgage debt
  inflationAdjustedWealth: number;
  inflationAdjustedPropertyAssets: number;
  inflationAdjustedSavings: number;
  pensionIncome: number;
  totalIncome: number; // This will show gross income in the table
  expenses: number;
  spendableIncome?: number;
  fundingShortfall?: number; // Closing cash deficit after annual cash flows and life events
  lifeEventImpact?: number; // net lump sum impact this year (positive=income, negative=expense)
  housePurchaseOccurred?: boolean; // true in the year the house was purchased
  reverseMortgageInitialDrawdown?: number;
  reverseMortgageScheduledDrawdown?: number;
  reverseMortgageCashProceedsToSavings?: number;
  reverseMortgageExistingMortgagePayoff?: number;
  reverseMortgageFees?: number;
  reverseMortgageRepayment?: number;
  reverseMortgageInterest?: number;
  reverseMortgageUncappedDebt?: number;
  reverseMortgageCappedSettlementDebt?: number;
  reverseMortgageRemainingHomeEquity?: number;

  // Internal tax tracking fields (not displayed in table)
  grossIncome?: number;
  incomeTax?: number;
  medicareLevy?: number;
  netIncome?: number;
  superContributionsTax?: number;
}

// Financial plan calculation result
export interface FinancialPlanResult {
  projection: YearlyWealth[];
  finalWealth: number;
  finalNetSavings: number;
  summary: string;
}

// Asset state for calculations
export interface AssetState {
  propertyAssets: number;
  primaryHomeAssets?: number;
  savings: number;
  mortgageBalance: number;
  reverseMortgageDebt?: number;
  superannuationBalance: number;
  partnerSuperBalance: number;
}

// Income calculation components
export interface IncomeComponents {
  // Employment income
  grossEmploymentIncome: number;
  netEmploymentIncome: number;
  totalSuperContributions: number;
  totalPackageAmount: number;

  // Pension income
  userPension: number;
  partnerPension: number;
  totalPensionIncome: number;

  // Other income
  rentalIncome: number;

  // Total income figures
  displayTotalIncome: number; // For table display
  spendableIncome: number; // Actual spendable after tax

  // Tax information
  taxBreakdown: TaxBreakdown;
}

// Tax calculation breakdown
export interface TaxBreakdown {
  grossIncome: number;
  incomeTax: number;
  medicareLevy: number;
  netIncome: number;
  superContributionsTax: number;
}

// Cash flow processing result
export interface CashFlowResult {
  updatedAssets: AssetState;
  shortfall: number;
  mortgageInterestPaid: number;
  mortgagePrincipalPaid: number;
  expensesFromAssets: number;
}

// Expense optimization result
export interface OptimizationResult {
  /** Whether optimalExpense passed the modeled working-year cash-flow constraint. */
  feasible: boolean;
  optimalExpense: number;
  finalWealth: number;
  iterations: number;
  converged: boolean;
  limitingFactor?: 'search-bounds' | 'working-cash-flow';
}

// Lifetime income calculation components
export interface LifetimeIncomeComponents {
  totalSalaryIncome: number;
  totalPartnerSalaryIncome: number;
  totalPensionIncome: number;
  totalRentalIncome: number;
  totalLifetimeIncome: number;
}

// Validation result for expenses
export interface ExpenseValidationResult {
  isReasonable: boolean;
  adjustedExpense: number;
  reason: string;
}

// Asset growth calculation result
export interface AssetGrowthResult {
  updatedAssets: AssetState;
  inflationAdjustedValues: {
    inflationAdjustmentFactor: number;
    inflationAdjustedWealth: number;
    inflationAdjustedPropertyAssets: number;
    inflationAdjustedNetSavings: number;
  };
}
