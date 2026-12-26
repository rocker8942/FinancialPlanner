import { afterEach, describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'

// Static and behavioural guards for the two scripts in index.html that keep financial data out of
// links and analytics.
const firstScript = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? ''
const googleTagSnippet = indexHtml.slice(
  indexHtml.indexOf('<script async src="https://www.googletagmanager.com/gtag/js')
)

describe('index.html privacy guards', () => {
  it('drops the query string and fragment before any other script runs', () => {
    const strip = indexHtml.indexOf("history.replaceState(history.state, '', pathOnly(location.href))")
    const googleTag = indexHtml.indexOf('<script async src="https://www.googletagmanager.com/gtag/js')

    expect(strip).toBeGreaterThan(-1)
    expect(googleTag).toBeGreaterThan(strip)
  })

  it('removes the query string and the fragment from an old share link', () => {
    window.history.replaceState({}, '', '/retirementplanner?income=120000&savings=50000#share=abc')

    new Function(firstScript)()

    expect(window.location.pathname).toBe('/retirementplanner')
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
  })

  it('keeps the query string and the fragment out of every URL the app pushes afterwards', () => {
    new Function(firstScript)()

    window.history.pushState({ page: 'kr' }, '', '/kr/retirementplanner?income=120000#share=abc')
    expect(window.location.pathname).toBe('/kr/retirementplanner')
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
    expect(window.history.state).toEqual({ page: 'kr' })

    window.history.replaceState({ page: 'home' }, '', '/?savings=50000#share=def')
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')

    // A call without a URL keeps the current address and must not turn into a path named "undefined".
    window.history.pushState({}, '', undefined)
    expect(window.location.pathname).toBe('/')
  })

  it('gives GA4 the origin and the path only, never the full page URL', () => {
    const set = googleTagSnippet.indexOf("gtag('set', measured)")
    const config = googleTagSnippet.indexOf("gtag('config'")

    expect(set).toBeGreaterThan(-1)
    expect(config).toBeGreaterThan(set)
    expect(googleTagSnippet).toContain('page_location: window.location.origin + window.location.pathname')
    expect(googleTagSnippet).not.toContain('location.href')
  })

  it('reduces the referrer GA4 receives to its origin', () => {
    expect(googleTagSnippet).toContain('referrerOrigin = new URL(document.referrer).origin')
    expect(googleTagSnippet).not.toMatch(/page_referrer:\s*document\.referrer/)
  })

  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })
})
