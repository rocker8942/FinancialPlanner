import { describe, expect, it } from 'vitest';
import {
  calculateFinancialPlanModular,
  optimizeExpenseToZeroNetWorth,
  type FinancialProfile
} from 'shared-calculations';

const homeownerProfile: FinancialProfile = {
  propertyAssets: 0,
  primaryHomeValue: 1_400_000,
  savings: 120_000,
  mortgageBalance: 0,
  superannuationBalance: 0,
  partnerSuperBalance: 0,
  mortgageRate: 0.06,
  superannuationRate: 0,
  salary: 0,
  partnerSalary: 0,
  expenses: 0,
  currentAge: 60,
  retireAge: 60,
  deathAge: 66,
  savingsGrowthRate: 0,
  propertyGrowthRate: 0,
  propertyRentalYield: 0,
  cpiGrowthRate: 0,
  partnerAge: 60,
  partnerRetireAge: 60,
  relationshipStatus: 'single',
  isHomeowner: true
};

describe('optimal expense property accounting', () => {
  it('does not treat a retained primary home as spendable cash', () => {
    const result = optimizeExpenseToZeroNetWorth(homeownerProfile);
    const plan = calculateFinancialPlanModular({
      ...homeownerProfile,
      expenses: result.optimalExpense
    });

    expect(result.optimalExpense).toBeLessThan(50_000);
    expect(Math.abs(plan.finalNetSavings)).toBeLessThan(1_000);
    expect(plan.finalWealth).toBeGreaterThan(1_000_000);
  });

  it('counts reverse-mortgage cash without counting the home twice', () => {
    const result = optimizeExpenseToZeroNetWorth({
      ...homeownerProfile,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 60,
        initialDrawdown: 200_000,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      }
    });

    expect(result.optimalExpense).toBeGreaterThan(30_000);
    expect(result.optimalExpense).toBeLessThan(80_000);
  });
});
