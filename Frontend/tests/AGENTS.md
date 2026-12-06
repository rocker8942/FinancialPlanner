# E2E TEST GUIDE

## OVERVIEW

Playwright browser tests for planner loading, financial interactions, and narrow/mobile layout behavior.

## STRUCTURE

```text
e2e/
├── financial-planner.spec.ts   # Main feature flow
├── simple-load-test.spec.ts    # Basic route smoke check
└── *mobile* / *narrow* specs   # Responsive diagnostics and regressions
```

## CONVENTIONS

- Playwright starts Vite at `http://localhost:5173`; local runs reuse an existing server.
- Use role/label-based locators where practical; test visible behavior rather than component internals.
- Add assertions that fail on the regression. Screenshots and console logging are supporting evidence, not the verdict.
- Start with Chromium for focused iteration; use all configured projects for broad release confidence.
- CI settings use one worker, two retries, trace on first retry, and screenshots only on failure.

## ANTI-PATTERNS

- Do not use `radio-button-spacing.spec.ts` or `mobile-viewport.spec.ts` alone as proof; portions are diagnostic and intentionally non-failing.
- Do not duplicate the same viewport scenario across another debug-named spec without consolidating the assertion intent.
- Do not depend on backend authentication for the active planner flow.
- Do not assume browser binaries are installed merely because dependencies are restored.

## COMMANDS

```powershell
npm run test:e2e --workspace Frontend -- --project=chromium
npm run test:e2e --workspace Frontend
npx playwright install
```

## NOTES

- Vitest excludes this directory; unit tests belong under `Frontend/src/**/__tests__`.
- Azure Pipelines currently does not install browsers or execute this suite.
