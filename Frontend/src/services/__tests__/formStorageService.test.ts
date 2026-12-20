import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { FormStorageService, formStorageService, type StoredFinancialData } from '../formStorageService'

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
    formStorageService.cancelAutoSave()
    formStorageService.clearStorage('au')
    formStorageService.clearStorage('kr')
    localStorage.clear()
    vi.useRealTimers()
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
    expect(formStorageService.getSaveStatus('au')).toBe('failed')
  })

  it('keeps the plan in memory when the browser rejects the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })

    const saved = formStorageService.saveToStorage(plan, 'au')

    expect(saved).toBe(false)
    expect(formStorageService.getSaveStatus('au')).toBe('failed')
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
    expect(formStorageService.getSaveStatus('au')).toBe('failed')
  })

  it('stores the plan encrypted at the next successful save', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    formStorageService.saveToStorage(plan, 'au')
    setItem.mockRestore()

    const saved = formStorageService.saveToStorage(plan, 'au')

    expect(saved).toBe(true)
    expect(formStorageService.getSaveStatus('au')).toBe('idle')
    expect(localStorage.getItem(storageKey)?.startsWith('encrypted:')).toBe(true)
    expect(formStorageService.loadFromStorage('au')?.savings).toBe(4321)
  })

  it('loads a plan that an earlier version stored as plaintext, then saves it encrypted', () => {
    localStorage.setItem(storageKey, JSON.stringify(plan))

    const loaded = formStorageService.loadFromStorage('au')

    expect(loaded?.savings).toBe(4321)
    expect(localStorage.getItem(storageKey)?.startsWith('encrypted:')).toBe(true)
    expect(formStorageService.getSaveStatus('au')).toBe('idle')
  })

  it('still loads a plaintext plan when it cannot be saved encrypted yet', () => {
    localStorage.setItem(storageKey, JSON.stringify(plan))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })

    const loaded = formStorageService.loadFromStorage('au')

    expect(loaded?.savings).toBe(4321)
    expect(formStorageService.getSaveStatus('au')).toBe('failed')
  })

  it('keeps the displayed draft marked unsaved when the other locale migrates, until the draft itself is saved', () => {
    const koreanKey = 'financialPlannerData_kr'
    const locale = ref('au')
    const displayedStatus = computed(() => formStorageService.getSaveStatus(locale.value))
    const priorPlan = { ...plan, currentAge: 57 }
    const australianEdit = { ...priorPlan, currentAge: 58 }
    formStorageService.saveToStorage(priorPlan, 'au')
    const persistedAustralia = localStorage.getItem(storageKey)
    localStorage.setItem(koreanKey, JSON.stringify({ ...plan, currentAge: 44 }))

    const originalSetItem = Storage.prototype.setItem
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage, key, value
    ) {
      if (key === storageKey) throw new DOMException('Synthetic refusal', 'QuotaExceededError')
      originalSetItem.call(this, key, value)
    })

    expect(formStorageService.saveToStorage(australianEdit, 'au')).toBe(false)
    expect(displayedStatus.value).toBe('failed')
    locale.value = 'kr'
    expect(formStorageService.loadFromStorage('kr')?.currentAge).toBe(44)
    expect(displayedStatus.value).toBe('idle')
    const persistedKorea = localStorage.getItem(koreanKey)
    expect(persistedKorea).toMatch(/^encrypted:/)

    locale.value = 'au'
    expect(formStorageService.loadFromStorage('au')?.currentAge).toBe(58)
    expect(displayedStatus.value).toBe('failed')
    expect(localStorage.getItem(storageKey)).toBe(persistedAustralia)
    expect(new FormStorageService().loadFromStorage('au')?.currentAge).toBe(57)

    write.mockRestore()
    expect(formStorageService.saveToStorage(australianEdit, 'au')).toBe(true)
    expect(displayedStatus.value).toBe('idle')
    expect(localStorage.getItem(storageKey)).toMatch(/^encrypted:/)
    expect(new FormStorageService().loadFromStorage('au')?.currentAge).toBe(58)
    expect(localStorage.getItem(koreanKey)).toBe(persistedKorea)
  })

  it('keeps each locale’s latest pending edit until that locale’s debounced write completes', () => {
    vi.useFakeTimers()
    const koreanKey = 'financialPlannerData_kr'
    formStorageService.autoSave({ ...plan, currentAge: 57 }, 'au')
    formStorageService.autoSave({ ...plan, currentAge: 44 }, 'kr')
    formStorageService.autoSave({ ...plan, currentAge: 58 }, 'au')

    expect(formStorageService.getSaveStatus('au')).toBe('saving')
    expect(formStorageService.getSaveStatus('kr')).toBe('saving')
    expect(formStorageService.loadFromStorage('au')?.currentAge).toBe(58)
    expect(formStorageService.loadFromStorage('kr')?.currentAge).toBe(44)
    expect(localStorage.getItem(storageKey)).toBeNull()
    expect(localStorage.getItem(koreanKey)).toBeNull()

    vi.advanceTimersByTime(500)

    expect(formStorageService.getSaveStatus('au')).toBe('idle')
    expect(formStorageService.getSaveStatus('kr')).toBe('idle')
    const freshSession = new FormStorageService()
    expect(freshSession.loadFromStorage('au')?.currentAge).toBe(58)
    expect(freshSession.loadFromStorage('kr')?.currentAge).toBe(44)
  })
})
