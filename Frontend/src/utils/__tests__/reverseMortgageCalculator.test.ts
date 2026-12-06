import { describe, expect, it } from 'vitest'
import {
  calculateExpenseToZeroNetWorthModular,
  calculateFinancialPlanModular,
  calculateReverseMortgageProjection,
  DEFAULT_AU_PRIVATE_REVERSE_MORTGAGE_ASSUMPTIONS,
  type FinancialProfile,
  type ReverseMortgageCalculationInput
} from '../../../../Shared/src/index'

const createProfile = (overrides: Partial<FinancialProfile> = {}): FinancialProfile => ({
  propertyAssets: 900000,
  primaryHomeValue: 900000,
  savings: 120000,
  mortgageBalance: 100000,
  mortgageRate: 0.06,
  superannuationBalance: 250000,
  partnerSuperBalance: 0,
  superannuationRate: 0.06,
  salary: 0,
  partnerSalary: 0,
  expenses: 50000,
  currentAge: 67,
  retireAge: 67,
  deathAge: 70,
  savingsGrowthRate: 0.03,
  propertyGrowthRate: 0.02,
  propertyRentalYield: 0,
  cpiGrowthRate: 0.025,
  partnerAge: 67,
  partnerRetireAge: 67,
  relationshipStatus: 'single',
  isHomeowner: true,
  ...overrides
})

const createInput = (overrides: Partial<ReverseMortgageCalculationInput> = {}): ReverseMortgageCalculationInput => ({
  currentAge: 67,
  deathAge: 69,
  homeValue: 900000,
  propertyGrowthRate: 0.02,
  existingMortgageBalance: 80000,
  plan: {
    enabled: true,
    startAge: 67,
    initialDrawdown: 50000,
    scheduledAnnualDrawdown: 12000,
    drawdownGrowthRate: 0.03,
    annualInterestRate: 0.08,
    annualFee: 500,
    setupFee: 1000,
    annualRepayment: 4000,
    repaymentGrowthRate: 0.02,
    payOffExistingMortgage: true
  },
  ...overrides
})

describe('reverse mortgage disabled behavior', () => {
  it('preserves financial plan output exactly when reverse mortgage is disabled', () => {
    const profile = createProfile()

    const withoutReverseMortgage = calculateFinancialPlanModular(profile)
    const withDisabledReverseMortgage = calculateFinancialPlanModular({
      ...profile,
      reverseMortgagePlan: {
        enabled: false,
        startAge: 67,
        initialDrawdown: 0,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0.08,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      }
    })

    expect(withDisabledReverseMortgage).toEqual(withoutReverseMortgage)
  })
})

describe('government Home Equity Access Scheme mode', () => {
  it('converts fortnightly payments to annual proceeds and ignores private-only settings', () => {
    const result = calculateReverseMortgageProjection(createInput({
      plan: {
        ...createInput().plan,
        productType: 'heas',
        governmentFortnightlyPayment: 500,
        governmentAdvancePayment: 10000,
        governmentMaximumLoan: 50000,
        annualInterestRate: 0.0395,
        annualFee: 999,
        annualRepayment: 999
      }
    }))

    expect(result.validation.isEligible).toBe(true)
    expect(result.years[0].initialDrawdown).toBe(10000)
    expect(result.years[0].scheduledDrawdown).toBe(13000)
    expect(result.years[0].cashProceedsToSavings).toBe(23000)
    expect(result.years[0].fees).toBe(0)
    expect(result.years[0].repayment).toBe(0)
  })

  it('stops HEAS payments at the configured maximum loan amount', () => {
    const result = calculateReverseMortgageProjection(createInput({
      deathAge: 72,
      plan: {
        ...createInput().plan,
        productType: 'heas',
        governmentFortnightlyPayment: 1000,
        governmentAdvancePayment: 0,
        governmentMaximumLoan: 20000,
        annualInterestRate: 0
      }
    }))

    expect(result.years[0].scheduledDrawdown).toBe(20000)
    expect(result.years[1].scheduledDrawdown).toBe(0)
  })
})

describe('reverse mortgage financial plan integration', () => {
  it('applies reverse mortgage cash flow, ordinary mortgage payoff, and debt once in the yearly sequence', () => {
    // Given
    const profile = createProfile({
      deathAge: 69,
      expenses: 0,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 50000,
        scheduledAnnualDrawdown: 12000,
        drawdownGrowthRate: 0.03,
        annualInterestRate: 0.08,
        annualFee: 500,
        setupFee: 1000,
        annualRepayment: 4000,
        repaymentGrowthRate: 0.02,
        payOffExistingMortgage: true
      }
    })

    // When
    const result = calculateFinancialPlanModular(profile)

    // Then
    const firstYear = result.projection[0]
    const secondYear = result.projection[1]

    expect(firstYear.rawSavings).toBe(178000)
    expect(firstYear.mortgageBalance).toBe(0)
    expect(firstYear.reverseMortgageInitialDrawdown).toBe(50000)
    expect(firstYear.reverseMortgageScheduledDrawdown).toBe(12000)
    expect(firstYear.reverseMortgageCashProceedsToSavings).toBe(62000)
    expect(firstYear.reverseMortgageExistingMortgagePayoff).toBe(100000)
    expect(firstYear.reverseMortgageFees).toBe(1500)
    expect(firstYear.reverseMortgageRepayment).toBe(4000)
    expect(firstYear.reverseMortgageInterest).toBeCloseTo(12760, 2)
    expect(firstYear.reverseMortgageUncappedDebt).toBeCloseTo(172260, 2)
    expect(firstYear.reverseMortgageCappedSettlementDebt).toBeCloseTo(172260, 2)
    expect(firstYear.totalDebt).toBeCloseTo(172260, 2)
    expect(firstYear.reverseMortgageRemainingHomeEquity).toBeCloseTo(727740, 2)
    // Capitalised reverse-mortgage interest remains in total debt, not in
    // financial assets. Net wealth still reflects the debt separately.
    expect(firstYear.savings).toBeCloseTo(428000, 2)
    expect(firstYear.wealth).toBeCloseTo(2055740, 2)

    expect(secondYear.reverseMortgageInitialDrawdown).toBe(0)
    expect(secondYear.reverseMortgageExistingMortgagePayoff).toBe(0)
    expect(secondYear.reverseMortgageScheduledDrawdown).toBeCloseTo(12360, 2)
    expect(secondYear.reverseMortgageCashProceedsToSavings).toBeCloseTo(12360, 2)
    expect(secondYear.reverseMortgageRepayment).toBeCloseTo(4080, 2)
    expect(secondYear.reverseMortgageCappedSettlementDebt).toBeCloseTo(195523.2, 2)
  })

  it('uses the lived-in home as collateral instead of investment property', () => {
    // Given
    const profile = createProfile({
      propertyAssets: 900000,
      primaryHomeValue: 300000,
      savings: 0,
      mortgageBalance: 0,
      expenses: 0,
      deathAge: 67,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 50000,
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

    // When
    const firstYear = calculateFinancialPlanModular(profile).projection[0]

    // Then
    expect(firstYear.reverseMortgageCappedSettlementDebt).toBe(50000)
    expect(firstYear.reverseMortgageRemainingHomeEquity).toBe(250000)
    expect(firstYear.propertyAssets).toBe(1200000)
  })

  it('uses reverse mortgage debt when calculating final net savings and optimizer results', () => {
    // Given
    const disabledProfile = createProfile({
      currentAge: 67,
      retireAge: 67,
      deathAge: 80,
      propertyAssets: 900000,
      primaryHomeValue: 900000,
      // Keep enough liquid assets for terminal net-financial-assets optimization
      // to be feasible after capitalised reverse-mortgage interest and fees.
      savings: 500000,
      mortgageBalance: 0,
      superannuationBalance: 0,
      expenses: 30000,
      propertyGrowthRate: 0.02,
      savingsGrowthRate: 0.02,
      cpiGrowthRate: 0.02,
      relationshipStatus: 'single',
      isHomeowner: true
    })
    const enabledProfile: FinancialProfile = {
      ...disabledProfile,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 40000,
        scheduledAnnualDrawdown: 25000,
        drawdownGrowthRate: 0.02,
        annualInterestRate: 0.08,
        annualFee: 500,
        setupFee: 1000,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      }
    }

    // When
    const disabledExpense = calculateExpenseToZeroNetWorthModular(disabledProfile)
    const enabledExpense = calculateExpenseToZeroNetWorthModular(enabledProfile)
    const enabledPlan = calculateFinancialPlanModular({
      ...enabledProfile,
      expenses: enabledExpense
    })
    const finalYear = enabledPlan.projection[enabledPlan.projection.length - 1]

    // Then
    expect(enabledExpense).toBeGreaterThan(0)
    expect(enabledExpense).toBeGreaterThan(disabledExpense)
    expect(finalYear.reverseMortgageCappedSettlementDebt).toBeGreaterThan(0)
    expect(enabledPlan.finalNetSavings).toBeCloseTo(finalYear.savings, 8)
    expect(Math.abs(enabledPlan.finalNetSavings)).toBeLessThan(50000)
  })

  it('increases optimal disposable expense when the initial drawdown increases', () => {
    const baseProfile = createProfile({
      currentAge: 67,
      retireAge: 67,
      deathAge: 80,
      propertyAssets: 0,
      primaryHomeValue: 1000000,
      savings: 500000,
      mortgageBalance: 0,
      superannuationBalance: 0,
      expenses: 30000,
      propertyGrowthRate: 0.02,
      savingsGrowthRate: 0.02,
      cpiGrowthRate: 0.02,
      relationshipStatus: 'single',
      isHomeowner: true,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 0,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0.08,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      }
    })

    const noDrawdownExpense = calculateExpenseToZeroNetWorthModular(baseProfile)
    const drawdownExpense = calculateExpenseToZeroNetWorthModular({
      ...baseProfile,
      reverseMortgagePlan: {
        ...baseProfile.reverseMortgagePlan!,
        initialDrawdown: 200000
      }
    })

    expect(drawdownExpense).toBeGreaterThan(noDrawdownExpense)
  })

  it('uses the paid-off mortgage balance when a reverse mortgage starts in a future year', () => {
    // Given
    const profile = createProfile({
      currentAge: 60,
      retireAge: 67,
      deathAge: 64,
      propertyAssets: 800000,
      propertyGrowthRate: 0,
      savings: 0,
      mortgageBalance: 50000,
      salary: 200000,
      expenses: 0,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 63,
        initialDrawdown: 20000,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: true
      }
    })

    // When
    const result = calculateFinancialPlanModular(profile)
    const beforeStart = result.projection.find(year => year.age === 62)
    const startYear = result.projection.find(year => year.age === 63)

    // Then
    expect(beforeStart?.mortgageBalance).toBe(0)
    expect(startYear?.reverseMortgageExistingMortgagePayoff).toBe(0)
    expect(startYear?.reverseMortgageCappedSettlementDebt).toBe(20000)
  })

  it('uses the actual start-year home value after a future house purchase', () => {
    // Given
    const profile = createProfile({
      currentAge: 60,
      retireAge: 60,
      deathAge: 64,
      propertyAssets: 0,
      propertyGrowthRate: 0.1,
      savings: 1000000,
      mortgageBalance: 0,
      isHomeowner: false,
      housePurchasePlan: {
        enabled: true,
        purchaseAge: 62,
        purchasePrice: 600000,
        downPaymentPercent: 100
      },
      reverseMortgagePlan: {
        enabled: true,
        startAge: 63,
        initialDrawdown: 50000,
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

    // When
    const result = calculateFinancialPlanModular(profile)
    const startYear = result.projection.find(year => year.age === 63)

    // Then
    expect(startYear?.propertyAssets).toBeCloseTo(660000, 8)
    expect(startYear?.reverseMortgageCappedSettlementDebt).toBe(50000)
    expect(startYear?.reverseMortgageRemainingHomeEquity).toBeCloseTo(610000, 8)
  })

  it('does not let an oversized reverse-mortgage repayment make savings negative', () => {
    // Given
    const profile = createProfile({
      deathAge: 67,
      savings: 0,
      mortgageBalance: 0,
      expenses: 0,
      reverseMortgagePlan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 1000,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 10000,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      }
    })

    // When
    const startYear = calculateFinancialPlanModular(profile).projection[0]

    // Then
    expect(startYear.reverseMortgageRepayment).toBe(1000)
    expect(startYear.reverseMortgageUncappedDebt).toBe(0)
    expect(startYear.rawSavings).toBe(0)
  })
})

describe('calculateReverseMortgageProjection', () => {
  it('returns inert zero-debt years when the optional model is disabled', () => {
    const result = calculateReverseMortgageProjection(createInput({
      homeValue: 0,
      deathAge: 67,
      plan: {
        ...createInput().plan,
        enabled: false,
        startAge: 40,
        initialDrawdown: 200000,
        scheduledAnnualDrawdown: 50000,
        payOffExistingMortgage: true
      },
      assumptions: {
        minimumBorrowerAge: 60,
        lvrAtMinimumAge: 0.15,
        lvrAnnualIncrease: -0.01,
        maximumLvr: 0.5,
        settlementDebtCapRate: 1
      }
    }))

    expect(result.validation).toEqual({
      isEligible: true,
      errors: [],
      maximumInitialDebt: 0,
      maximumLvr: 0
    })
    expect(result.years).toEqual([{
      age: 67,
      homeValue: 0,
      initialDrawdown: 0,
      scheduledDrawdown: 0,
      cashProceedsToSavings: 0,
      existingMortgagePayoff: 0,
      fees: 0,
      repayment: 0,
      annualInterest: 0,
      uncappedDebt: 0,
      cappedSettlementDebt: 0,
      remainingHomeEquity: 0
    }])
  })

  it('applies first-year drawdowns, existing mortgage payoff, fees, repayments, then interest', () => {
    const result = calculateReverseMortgageProjection(createInput())

    expect(result.validation.isEligible).toBe(true)
    expect(result.years[0]).toMatchObject({
      age: 67,
      homeValue: 900000,
      initialDrawdown: 50000,
      scheduledDrawdown: 12000,
      cashProceedsToSavings: 62000,
      existingMortgagePayoff: 80000,
      fees: 1500,
      repayment: 4000
    })
    expect(result.years[0].annualInterest).toBeCloseTo(11160, 2)
    expect(result.years[0].uncappedDebt).toBeCloseTo(150660, 2)
    expect(result.years[0].cappedSettlementDebt).toBeCloseTo(150660, 2)
    expect(result.years[0].remainingHomeEquity).toBeCloseTo(749340, 2)
  })

  it('does not double-count an existing mortgage payoff as savings cash proceeds', () => {
    const result = calculateReverseMortgageProjection(createInput())

    expect(result.years[0].cashProceedsToSavings).toBe(62000)
    expect(result.years[0].existingMortgagePayoff).toBe(80000)
    expect(result.years[1].cashProceedsToSavings).toBeCloseTo(12360, 2)
    expect(result.years[1].existingMortgagePayoff).toBe(0)
  })

  it('keeps the first-year home value ungrown and grows property from the second year onward', () => {
    const result = calculateReverseMortgageProjection(createInput())

    expect(result.years.map(year => year.homeValue)).toEqual([
      900000,
      918000,
      936360
    ])
  })

  it('compounds scheduled drawdowns and repayments from the active-year index', () => {
    const result = calculateReverseMortgageProjection(createInput())

    expect(result.years[1].scheduledDrawdown).toBeCloseTo(12360, 2)
    expect(result.years[1].repayment).toBeCloseTo(4080, 2)
    expect(result.years[2].scheduledDrawdown).toBeCloseTo(12730.8, 2)
    expect(result.years[2].repayment).toBeCloseTo(4161.6, 2)
  })

  it('reports validation errors for malformed assumptions and LVR breaches', () => {
    const result = calculateReverseMortgageProjection(createInput({
      homeValue: 100000,
      plan: {
        ...createInput().plan,
        startAge: 59,
        initialDrawdown: 80000
      },
      assumptions: {
        ...DEFAULT_AU_PRIVATE_REVERSE_MORTGAGE_ASSUMPTIONS,
        minimumBorrowerAge: 60,
        lvrAtMinimumAge: 0.15,
        lvrAnnualIncrease: -0.01
      }
    }))

    expect(result.validation.isEligible).toBe(false)
    expect(result.validation.errors).toEqual([
      'minimum-age',
      'assumption-lvr-annual-increase',
      'lvr-exceeded'
    ])
    expect(result.validation.maximumInitialDebt).toBe(15000)
    expect(result.years.every(year =>
      year.initialDrawdown === 0
      && year.scheduledDrawdown === 0
      && year.cashProceedsToSavings === 0
      && year.existingMortgagePayoff === 0
      && year.fees === 0
      && year.repayment === 0
      && year.annualInterest === 0
      && year.uncappedDebt === 0
      && year.cappedSettlementDebt === 0
    )).toBe(true)
  })

  it.each([
    {
      name: 'an under-age borrower',
      input: createInput({
        currentAge: 59,
        deathAge: 61,
        plan: {
          ...createInput().plan,
          startAge: 59
        }
      }),
      error: 'minimum-age'
    },
    {
      name: 'a missing home value',
      input: createInput({ homeValue: 0 }),
      error: 'home-value'
    }
  ])('keeps the plan inert for $name', ({ input, error }) => {
    // When
    const result = calculateReverseMortgageProjection(input)

    // Then
    expect(result.validation.isEligible).toBe(false)
    expect(result.validation.errors).toContain(error)
    expect(result.years.every(year =>
      year.initialDrawdown === 0
      && year.scheduledDrawdown === 0
      && year.cashProceedsToSavings === 0
      && year.existingMortgagePayoff === 0
      && year.fees === 0
      && year.repayment === 0
      && year.annualInterest === 0
      && year.uncappedDebt === 0
      && year.cappedSettlementDebt === 0
    )).toBe(true)
  })

  it('caps a repayment at the debt available before interest', () => {
    // Given
    const input = createInput({
      existingMortgageBalance: 0,
      plan: {
        ...createInput().plan,
        initialDrawdown: 1000,
        scheduledAnnualDrawdown: 0,
        annualInterestRate: 0,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 10000,
        payOffExistingMortgage: false
      }
    })

    // When
    const result = calculateReverseMortgageProjection(input)

    // Then
    expect(result.validation.isEligible).toBe(true)
    expect(result.years[0].repayment).toBe(1000)
    expect(result.years[0].uncappedDebt).toBe(0)
    expect(result.years[0].cappedSettlementDebt).toBe(0)
  })

  it('caps settlement debt without capping compounding debt during property decline', () => {
    const result = calculateReverseMortgageProjection(createInput({
      homeValue: 100000,
      propertyGrowthRate: -0.5,
      existingMortgageBalance: 0,
      plan: {
        enabled: true,
        startAge: 67,
        initialDrawdown: 90000,
        scheduledAnnualDrawdown: 0,
        drawdownGrowthRate: 0,
        annualInterestRate: 0.2,
        annualFee: 0,
        setupFee: 0,
        annualRepayment: 0,
        repaymentGrowthRate: 0,
        payOffExistingMortgage: false
      },
      assumptions: {
        ...DEFAULT_AU_PRIVATE_REVERSE_MORTGAGE_ASSUMPTIONS,
        lvrAtMinimumAge: 1,
        maximumLvr: 1,
        settlementDebtCapRate: 1
      }
    }))

    expect(result.years[1].homeValue).toBe(50000)
    expect(result.years[1].uncappedDebt).toBeCloseTo(129600, 2)
    expect(result.years[1].cappedSettlementDebt).toBe(50000)
    expect(result.years[1].remainingHomeEquity).toBe(0)
  })
})
