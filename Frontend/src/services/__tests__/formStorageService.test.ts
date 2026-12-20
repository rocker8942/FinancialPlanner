import { afterEach, describe, expect, it, vi } from 'vitest'
import { formStorageService, storageSaveFailed, type StoredFinancialData } from '../formStorageService'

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

  it('normalizes malformed reverse mortgage values during profile conversion', () => {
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

describe('FormStorageService when a save fails', () => {
  const plan = { ...formStorageService.getDefaultValues(), savings: 4321 }
  const storageKey = 'financialPlannerData_au'

  afterEach(() => {
    vi.restoreAllMocks()
    formStorageService.clearStorage('au')
    localStorage.clear()
    storageSaveFailed.value = false
  })

  it('stores nothing as plaintext when encryption fails and keeps the plan in memory', () => {
    // The encryption key comes from localStorage, so denied access fails the encryption
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access is denied', 'SecurityError')
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const saved = formStorageService.saveToStorage(plan, 'au')

    expect(saved).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
    expect(storageSaveFailed.value).toBe(true)
  })

  it('keeps the plan in memory when the browser rejects the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })

    const saved = formStorageService.saveToStorage(plan, 'au')

    expect(saved).toBe(false)
    expect(storageSaveFailed.value).toBe(true)
  })

  it('loads the newest plan from memory for the rest of the session', () => {
    formStorageService.saveToStorage({ ...plan, savings: 1 }, 'au')
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    formStorageService.saveToStorage(plan, 'au')
    setItem.mockRestore()

    const loaded = formStorageService.loadFromStorage('au')

    expect(loaded?.savings).toBe(4321)
    expect(storageSaveFailed.value).toBe(true)
  })

  it('stores the plan encrypted at the next successful save', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    formStorageService.saveToStorage(plan, 'au')
    setItem.mockRestore()

    const saved = formStorageService.saveToStorage(plan, 'au')

    expect(saved).toBe(true)
    expect(storageSaveFailed.value).toBe(false)
    expect(localStorage.getItem(storageKey)?.startsWith('encrypted:')).toBe(true)
    expect(formStorageService.loadFromStorage('au')?.savings).toBe(4321)
  })

  it('loads a plan that an earlier version stored as plaintext, then saves it encrypted', () => {
    localStorage.setItem(storageKey, JSON.stringify(plan))

    const loaded = formStorageService.loadFromStorage('au')

    expect(loaded?.savings).toBe(4321)
    expect(localStorage.getItem(storageKey)?.startsWith('encrypted:')).toBe(true)
    expect(storageSaveFailed.value).toBe(false)
  })

  it('still loads a plaintext plan when it cannot be saved encrypted yet', () => {
    localStorage.setItem(storageKey, JSON.stringify(plan))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })

    const loaded = formStorageService.loadFromStorage('au')

    expect(loaded?.savings).toBe(4321)
    expect(storageSaveFailed.value).toBe(true)
  })
})
