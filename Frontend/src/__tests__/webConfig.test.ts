/// <reference types="node" />
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import webConfig from '../../public/web.config?raw'

// Guards for the hosting configuration that the build copies to dist/web.config.
const inlineScripts = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1].replace(/\r\n?/g, '\n'))
const hashOf = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const header = (name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(webConfig)?.[1] ?? null
const csp = header('Content-Security-Policy') ?? ''
const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.split(' ')[0] === name) ?? ''
// URL Rewrite matches the path without its leading slash. The patterns are anchored at both ends.
const denyPatterns = [...webConfig.matchAll(/<rule name="Deny[^"]*"[^>]*>\s*<match url="([^"]+)"/g)].map((m) => new RegExp(m[1], 'i'))

describe('web.config', () => {
  it('allows the inline scripts of index.html by their hash, and no other inline script', () => {
    const scriptSrc = directive('script-src')

    expect(inlineScripts.length).toBeGreaterThanOrEqual(2)
    for (const script of inlineScripts) expect(scriptSrc).toContain(hashOf(script))
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    expect(scriptSrc).not.toContain("'unsafe-eval'")
  })

  it('needs no inline event handler in index.html', () => {
    expect(indexHtml).not.toMatch(/\son[a-z]+=/)
  })

  it('allows nothing by default and closes the frame, object and base paths', () => {
    expect(directive('default-src')).toBe("default-src 'none'")
    expect(directive('object-src')).toBe("object-src 'none'")
    expect(directive('base-uri')).toBe("base-uri 'none'")
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(directive('form-action')).toBe("form-action 'self'")
  })

  it('lists only the origins the site, the Google tag and Cloudflare need', () => {
    const sources = [...csp.matchAll(/https:\/\/[a-z0-9.*-]+/gi)].map((m) => m[0])

    expect(new Set(sources)).toEqual(
      new Set([
        'https://www.googletagmanager.com',
        'https://www.google-analytics.com',
        'https://*.google-analytics.com',
        'https://analytics.google.com',
        'https://www.google.com',
        'https://static.cloudflareinsights.com',
        'https://cloudflareinsights.com',
        'https://ajax.cloudflare.com',
        'https://fonts.googleapis.com',
        'https://fonts.gstatic.com'
      ])
    )
  })

  it('sends the security headers', () => {
    expect(header('Strict-Transport-Security')).toBe('max-age=31536000')
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('X-Frame-Options')).toBe('DENY')
    expect(header('Referrer-Policy')).toBe('strict-origin')
    expect(header('Permissions-Policy')).not.toContain('=(self')
    expect(header('Permissions-Policy')).not.toContain('=*')
    expect(webConfig).toContain('<remove name="X-Powered-By" />')
  })

  it('never returns a detailed IIS error page', () => {
    expect(webConfig).toContain('<httpErrors errorMode="Custom"')
    expect(webConfig).toContain('path="404.html" responseMode="File"')
  })

  it('keeps dot segments, API paths and source maps away from the app', () => {
    const isDenied = (path: string) => denyPatterns.some((pattern) => pattern.test(path))

    for (const path of ['api/financialplan', 'api', 'health', 'diagnostics/ping', '.git/HEAD', 'assets/.env', 'assets/app.js.map', 'ASSETS/APP.JS.MAP']) {
      expect(isDenied(path), path).toBe(true)
    }
    for (const path of ['', 'retirementplanner', 'kr/retirementplanner', 'assets/index-abc.js', 'assets/index-abc.css', 'favicon.svg', 'robots.txt', '404.html']) {
      expect(isDenied(path), path).toBe(false)
    }
    expect(webConfig).toContain('<add input="{REQUEST_METHOD}" pattern="^(GET|HEAD)$"')
  })

  it('uses only sections that a site-level web.config may override', () => {
    expect(webConfig).not.toMatch(/<[a-z:]*requestFiltering\b/)
  })
})
