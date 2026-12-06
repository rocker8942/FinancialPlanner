import { describe, expect, it } from 'vitest'
import {
  calculateExpenseToZeroNetWorthModular,
  calculateFinancialPlanModular,
  type FinancialProfile
} from '../src/index'

const createRetiredHomeownerProfile = (initialDrawdown: number): FinancialProfile => ({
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
  expenses: 45_000,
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
  isHomeowner: true,
  reverseMortgagePlan: {
    enabled: true,
    startAge: 60,
    initialDrawdown,
    scheduledAnnualDrawdown: 0,
    drawdownGrowthRate: 0,
    annualInterestRate: 0,
    annualFee: 0,
    setupFee: 0,
    annualRepayment: 0,
    repaymentGrowthRate: 0,
    payOffExistingMortgage: false
  }
})

describe('reverse mortgage expense optimization', () => {
  it('does not lower optimal expense when an initial drawdown only moves home equity into cash', () => {
    // Given
    const withoutInitialDrawdown = createRetiredHomeownerProfile(0)
    const withInitialDrawdown = createRetiredHomeownerProfile(200_000)

    // When
    const expenseWithoutInitialDrawdown = calculateExpenseToZeroNetWorthModular(withoutInitialDrawdown)
    const expenseWithInitialDrawdown = calculateExpenseToZeroNetWorthModular(withInitialDrawdown)
    const chosenPlan = calculateFinancialPlanModular({
      ...withInitialDrawdown,
      expenses: expenseWithInitialDrawdown
    })

    // Then
    expect(expenseWithInitialDrawdown).toBeGreaterThanOrEqual(expenseWithoutInitialDrawdown)
    // The home remains in the estate. The optimizer target is spendable
    // financial wealth, which excludes retained home equity.
    expect(Math.abs(chosenPlan.finalNetSavings)).toBeLessThan(1_000)
  })

  it('searches beyond the conservative income bound when drawdowns are the only cashflow', () => {
    // Both scenarios start with no savings so drawdowns are the only cashflow;
    // otherwise the baseline can spend its savings and is not expected to be 0.
    const withoutCashflow = {
      ...createRetiredHomeownerProfile(0),
      savings: 0
    }
    const withCashflow = {
      ...createRetiredHomeownerProfile(0),
      savings: 0,
      reverseMortgagePlan: {
        ...createRetiredHomeownerProfile(0).reverseMortgagePlan!,
        scheduledAnnualDrawdown: 100_000
      }
    }

    const expenseWithoutCashflow = calculateExpenseToZeroNetWorthModular(withoutCashflow)
    const expenseWithCashflow = calculateExpenseToZeroNetWorthModular(withCashflow)

    expect(expenseWithoutCashflow).toBe(0)
    expect(expenseWithCashflow).toBeGreaterThan(50_000)
  })
})
