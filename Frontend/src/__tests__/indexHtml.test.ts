import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'

// Static guards for the two scripts in index.html that keep financial data out of links and analytics.
describe('index.html privacy guards', () => {
  it('drops the query string and fragment before any other script runs', () => {
    const strip = indexHtml.indexOf("history.replaceState(history.state, '', location.pathname)")
    const googleTag = indexHtml.indexOf('<script async src="https://www.googletagmanager.com/gtag/js')

    expect(strip).toBeGreaterThan(-1)
    expect(googleTag).toBeGreaterThan(strip)
  })
})
