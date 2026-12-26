import { describe, expect, it, vi } from 'vitest'
import { measuredPageLocation, reportRouteChange } from '../analytics'

describe('analytics page location', () => {
  it('contains the origin and the path only', () => {
    expect(measuredPageLocation('/kr/retirementplanner')).toBe('http://localhost:3000/kr/retirementplanner')
  })

  it('defaults to the current path', () => {
    expect(measuredPageLocation()).toBe(window.location.origin + window.location.pathname)
  })

  it('reports a route change to the Google tag without a query string or a fragment', () => {
    const gtag = vi.fn()
    window.gtag = gtag

    reportRouteChange('/retirementplanner')

    expect(gtag).toHaveBeenCalledWith('set', 'page_location', 'http://localhost:3000/retirementplanner')
    expect(gtag.mock.calls[0][2]).not.toMatch(/[?#]/)

    delete window.gtag
  })

  it('does nothing when the Google tag is blocked or not loaded', () => {
    delete window.gtag

    expect(() => reportRouteChange('/retirementplanner')).not.toThrow()
  })
})
