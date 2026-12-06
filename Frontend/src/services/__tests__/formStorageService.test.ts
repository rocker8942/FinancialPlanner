import { describe, expect, it, vi } from 'vitest'
import { formStorageService, type StoredFinancialData } from '../formStorageService'

const reverseMortgagePlan = {
  enabled: true,
  startAge: 70,
  initialDrawdown: 0,
  scheduledAnnualDrawdown: 12000,
  drawdownGrowthRate: 0.03,
  annualInterestRate: 0.08,
  annualFee: 0,
  setupFee: 1000,
  annualRepayment: 4000,
  repaymentGrowthRate: 0.02,
  payOffExistingMortgage: true
} as const

describe('FormStorageService reverse mortgage persistence', () => {
  it('defaults legacy saved profiles to a disabled reverse mortgage plan', () => {
    const defaults = formStorageService.getDefaultValues()
    const { reverseMortgagePlan: _legacyField, ...legacyData } = defaults
    const loadFromStorage = vi.spyOn(formStorageService, 'loadFromStorage').mockReturnValue(
      legacyData as StoredFinancialData
    )

    const loaded = formStorageService.loadOrDefault('au')

    expect(loaded.reverseMortgagePlan).toEqual({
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
    })
    loadFromStorage.mockRestore()
  })

  it('round trips every reverse mortgage field into storage and FinancialProfile', () => {
    const stored = formStorageService.fieldsToStorageData({ reverseMortgagePlan })
    const fields = formStorageService.storageDataToFields(stored)
    const profile = formStorageService.storageDataToFinancialProfile(stored)

    expect(fields.reverseMortgagePlan).toEqual(reverseMortgagePlan)
    expect(profile.reverseMortgagePlan).toEqual(reverseMortgagePlan)
  })

  it('normalizes partial and non-finite reverse mortgage values on load', () => {
    // Given
    const malformed = formStorageService.getDefaultValues()
    Reflect.set(malformed, 'reverseMortgagePlan', {
      enabled: true,
      startAge: Number.NaN,
      scheduledAnnualDrawdown: 15000,
      annualInterestRate: Number.POSITIVE_INFINITY,
      payOffExistingMortgage: 'yes'
    })
    const loadFromStorage = vi.spyOn(formStorageService, 'loadFromStorage').mockReturnValue(malformed)

    // When
    const loaded = formStorageService.loadOrDefault('au')

    // Then
    expect(loaded.reverseMortgagePlan).toEqual({
      enabled: true,
      startAge: 67,
      initialDrawdown: 0,
      scheduledAnnualDrawdown: 15000,
      drawdownGrowthRate: 0,
      annualInterestRate: 0.08,
      annualFee: 0,
      setupFee: 0,
      annualRepayment: 0,
      repaymentGrowthRate: 0,
      payOffExistingMortgage: false
    })
    expect(Object.values(loaded.reverseMortgagePlan ?? {}).every(value =>
      typeof value !== 'number' || Number.isFinite(value)
    )).toBe(true)
    loadFromStorage.mockRestore()
  })

  it('normalizes malformed reverse mortgage values during share-profile conversion', () => {
    // Given
    const malformed = formStorageService.getDefaultValues()
    Reflect.set(malformed, 'reverseMortgagePlan', {
      enabled: 'true',
      startAge: 70,
      initialDrawdown: undefined,
      scheduledAnnualDrawdown: Number.NaN,
      drawdownGrowthRate: 0.04,
      annualInterestRate: 0.09,
      annualFee: null,
      setupFee: 1200,
      annualRepayment: Number.NEGATIVE_INFINITY,
      repaymentGrowthRate: 0.02,
      payOffExistingMortgage: true
    })

    // When
    const stored = formStorageService.fieldsToStorageData({ reverseMortgagePlan: malformed.reverseMortgagePlan })
    const fields = formStorageService.storageDataToFields(stored)
    const profile = formStorageService.storageDataToFinancialProfile(malformed)

    // Then
    expect(profile.reverseMortgagePlan).toEqual({
      enabled: false,
      startAge: 70,
      initialDrawdown: 0,
      scheduledAnnualDrawdown: 0,
      drawdownGrowthRate: 0.04,
      annualInterestRate: 0.09,
      annualFee: 0,
      setupFee: 1200,
      annualRepayment: 0,
      repaymentGrowthRate: 0.02,
      payOffExistingMortgage: true
    })
    expect(fields.reverseMortgagePlan).toEqual(profile.reverseMortgagePlan)
    expect(Object.values(profile.reverseMortgagePlan ?? {}).every(value =>
      typeof value !== 'number' || Number.isFinite(value)
    )).toBe(true)
  })
})
