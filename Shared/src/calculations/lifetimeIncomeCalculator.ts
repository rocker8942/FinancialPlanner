import type { FinancialProfile, LifetimeIncomeComponents } from '../types.js';
import type { ICountryConfig } from '../countryConfig.js';
import { auCountryConfig } from '../countries/au/index.js';

/**
 * Calculate total lifetime income for expense optimization
 */
export function calculateLifetimeIncome(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig
): LifetimeIncomeComponents {
  const years = profile.deathAge - profile.currentAge;

  if (years <= 0) {
    return {
      totalSalaryIncome: 0,
      totalPartnerSalaryIncome: 0,
      totalPensionIncome: 0,
      totalRentalIncome: 0,
      totalLifetimeIncome: 0
    };
  }

  // Calculate employment income with CPI growth
  const salaryIncome = calculateLifetimeSalaryIncome(profile);
  const partnerSalaryIncome = calculateLifetimePartnerSalaryIncome(profile);

  // Calculate approximate rental income over lifetime
  const rentalIncome = calculateLifetimeRentalIncome(profile, years);

  // Calculate pension income over lifetime
  const pensionIncome = calculateLifetimePensionIncome(profile, countryConfig);

  const totalLifetimeIncome = salaryIncome + partnerSalaryIncome + pensionIncome + rentalIncome;

  return {
    totalSalaryIncome: salaryIncome,
    totalPartnerSalaryIncome: partnerSalaryIncome,
    totalPensionIncome: pensionIncome,
    totalRentalIncome: rentalIncome,
    totalLifetimeIncome
  };
}

/**
 * Calculate lifetime salary income with CPI growth
 */
function calculateLifetimeSalaryIncome(profile: FinancialProfile): number {
  const workingYears = Math.max(0, Math.min(profile.retireAge, profile.deathAge) - profile.currentAge);
  let totalSalaryIncome = 0;

  // Sum CPI-adjusted salaries over working years
  for (let i = 0; i < workingYears; i++) {
    const cpiAdjustedSalary = profile.salary * Math.pow(1 + profile.cpiGrowthRate, i);
    totalSalaryIncome += cpiAdjustedSalary;
  }

  return totalSalaryIncome;
}

/**
 * Calculate lifetime partner salary income with CPI growth
 */
function calculateLifetimePartnerSalaryIncome(profile: FinancialProfile): number {
  if (profile.relationshipStatus !== 'couple') return 0;

  const partnerRetireAgeInUserTimeline = profile.currentAge + (profile.partnerRetireAge - profile.partnerAge);
  const partnerWorkingYears = Math.max(0, Math.min(partnerRetireAgeInUserTimeline, profile.deathAge) - profile.currentAge);
  let totalPartnerSalaryIncome = 0;

  // Sum CPI-adjusted partner salaries over working years
  for (let i = 0; i < partnerWorkingYears; i++) {
    const cpiAdjustedPartnerSalary = profile.partnerSalary * Math.pow(1 + profile.cpiGrowthRate, i);
    totalPartnerSalaryIncome += cpiAdjustedPartnerSalary;
  }

  return totalPartnerSalaryIncome;
}

/**
 * Calculate approximate rental income over lifetime
 * Note: This uses current property value for simplicity in optimization calculations
 */
function calculateLifetimeRentalIncome(profile: FinancialProfile, years: number): number {
  return profile.propertyAssets * profile.propertyRentalYield * years;
}

/**
 * Calculate lifetime pension income (approximation for optimization)
 */
function calculateLifetimePensionIncome(
  profile: FinancialProfile,
  countryConfig: ICountryConfig
): number {
  let totalPensionIncome = 0;
  const partnerSalary = profile.relationshipStatus === 'couple' ? profile.partnerSalary : 0;

  // Calculate approximate pension income over the lifetime
  for (let age = profile.currentAge; age < profile.deathAge; age++) {
    const currentPartnerAge = profile.partnerAge + (age - profile.currentAge);
    const yearsFromStart = age - profile.currentAge;

    // Use CPI-adjusted salaries for pension calculations
    const cpiAdjustedUserSalary = profile.salary * Math.pow(1 + profile.cpiGrowthRate, yearsFromStart);
    const cpiAdjustedPartnerSalary = partnerSalary * Math.pow(1 + profile.cpiGrowthRate, yearsFromStart);

    const currentUserSalary = age <= profile.retireAge ? cpiAdjustedUserSalary : 0;
    const partnerRetireAgeInUserTimeline = profile.currentAge + (profile.partnerRetireAge - profile.partnerAge);
    const currentPartnerSalary = age <= partnerRetireAgeInUserTimeline ? cpiAdjustedPartnerSalary : 0;

    // Use average asset values for approximation (this is simplified for optimization)
    const avgSavings = profile.savings;
    const avgSuper = profile.superannuationBalance;
    const avgMortgage = Math.max(0, profile.mortgageBalance * (1 - (age - profile.currentAge) / (profile.deathAge - profile.currentAge)));

    // CPI adjustment factor for both asset test thresholds and pension amounts
    const cpiAdjustmentFactor = Math.pow(1 + profile.cpiGrowthRate, yearsFromStart);

    const currentYear = new Date().getFullYear();
    const pensionAmounts = countryConfig.pension.getPensionAmounts({
      relationshipStatus: profile.relationshipStatus,
      isHomeowner: profile.isHomeowner,
      propertyAssets: profile.propertyAssets,
      savings: avgSavings,
      superannuation: avgSuper,
      mortgageBalance: avgMortgage,
      userSalary: currentUserSalary,
      partnerSalary: currentPartnerSalary,
      userPreRetirementSalary: profile.salary,
      partnerPreRetirementSalary: partnerSalary,
      userAge: age,
      partnerAge: currentPartnerAge,
      userBirthYear: currentYear - profile.currentAge,
      partnerBirthYear: currentYear - profile.partnerAge,
      cpiAdjustmentFactor,
      userNpsContributionYearsToDate: profile.userNpsContributionYears,
      partnerNpsContributionYearsToDate: profile.partnerNpsContributionYears,
      userCurrentAge: profile.currentAge
    });

    // Apply CPI growth to pension amounts
    const annualUserPension = pensionAmounts.userPension * cpiAdjustmentFactor;
    const annualPartnerPension = pensionAmounts.partnerPension * cpiAdjustmentFactor;

    totalPensionIncome += annualUserPension + annualPartnerPension;
  }

  return totalPensionIncome;
}

/**
 * Calculate total available resources (assets + lifetime income)
 */
export function calculateTotalAvailableResources(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig
): number {
  const currentAssets = profile.savings - profile.mortgageBalance + profile.superannuationBalance;
  const lifetimeIncome = calculateLifetimeIncome(profile, countryConfig);

  // Deduct planned house purchase down payment — it is a committed cash outflow
  // that reduces the money available for ongoing expenses.
  const housePurchaseCost = profile.housePurchasePlan?.enabled
    ? profile.housePurchasePlan.purchasePrice * (profile.housePurchasePlan.downPaymentPercent / 100)
    : 0;

  return Math.max(0, currentAssets + lifetimeIncome.totalLifetimeIncome - housePurchaseCost);
}

/**
 * Estimate average annual income over lifetime
 */
export function calculateAverageAnnualIncome(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig
): number {
  const years = profile.deathAge - profile.currentAge;
  if (years <= 0) return 0;

  const lifetimeIncome = calculateLifetimeIncome(profile, countryConfig);
  return lifetimeIncome.totalLifetimeIncome / years;
}

/**
 * Check if the profile has meaningful income streams
 */
export function hasMeaningfulIncomeStreams(
  profile: FinancialProfile,
  countryConfig: ICountryConfig = auCountryConfig
): boolean {
  const lifetimeIncome = calculateLifetimeIncome(profile, countryConfig);
  const currentAssets = profile.savings - profile.mortgageBalance + profile.superannuationBalance;

  const base = countryConfig.defaults.currencyBaseAmount;
  return lifetimeIncome.totalSalaryIncome > base * 5 ||
         lifetimeIncome.totalPartnerSalaryIncome > base * 5 ||
         lifetimeIncome.totalPensionIncome > base * 1.5 ||
         currentAssets > base ||
         lifetimeIncome.totalRentalIncome > base;
}
