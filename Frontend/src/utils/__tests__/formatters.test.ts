import { describe, it, expect } from 'vitest'
import { formatCurrency, formatNumber, parseFormattedNumber, formatPercentage } from '../formatters'

describe('formatCurrency', () => {
  it('should format positive numbers as currency', () => {
    expect(formatCurrency(1000)).toBe('$1,000')
    expect(formatCurrency(1000000)).toBe('$1,000,000')
  })

  it('should handle zero', () => {
    expect(formatCurrency(0)).toBe('$0')
  })

  it('should handle null and undefined', () => {
    expect(formatCurrency(null as any)).toBe('$0')
    expect(formatCurrency(undefined as any)).toBe('$0')
  })
})

describe('formatNumber', () => {
  it('should format numbers with commas', () => {
    expect(formatNumber(1000)).toBe('1,000')
    expect(formatNumber(1000000)).toBe('1,000,000')
  })

  it('should handle zero', () => {
    expect(formatNumber(0)).toBe('0')
  })
})

describe('parseFormattedNumber', () => {
  it('should parse currency strings', () => {
    expect(parseFormattedNumber('$1,000')).toBe(1000)
    expect(parseFormattedNumber('$1,000,000')).toBe(1000000)
  })

  it('should parse plain number strings', () => {
    expect(parseFormattedNumber('1000')).toBe(1000)
    expect(parseFormattedNumber('1,000')).toBe(1000)
  })

  it('should handle invalid strings', () => {
    expect(parseFormattedNumber('invalid')).toBe(0)
    expect(parseFormattedNumber('')).toBe(0)
  })
})

describe('formatPercentage', () => {
  it('should format decimal values as percentages', () => {
    expect(formatPercentage(0.03)).toBe('3')
    expect(formatPercentage(0.025)).toBe('2.5')
  })

  it('should handle zero', () => {
    expect(formatPercentage(0)).toBe('0')
  })

  it('should handle null and undefined', () => {
    expect(formatPercentage(null as any)).toBe('0')
    expect(formatPercentage(undefined as any)).toBe('0')
  })
})
