# FRONTEND GUIDE

## OVERVIEW

Vue 3 + TypeScript planner UI. The active experience is client-side, unauthenticated, locally calculated, and encrypted in browser storage.

## STRUCTURE

```text
src/
├── views/          # Route-level orchestration
├── components/     # Planner inputs, summaries, chart, navigation
├── services/       # Storage, pension facade, dormant API client
├── utils/          # Formatting, encryption, types, compatibility exports
├── router/         # Locale-aware routes plus dormant auth routes
└── locales/        # en-AU and ko-KR strings
tests/e2e/           # Playwright browser checks
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Bootstrap/shell | `src/main.ts`, `src/App.vue` | Pinia, router, i18n, persistent navigation |
| Planner orchestration | `src/views/HomeView.vue` | Computes locally through `shared-calculations` |
| Form model | `src/components/AssetInputFormRefactored.vue` | Emits profile and drives autosave |
| Visualization | `src/components/NetWealthChart.vue` | ECharts; large and stateful |
| Persistence | `src/services/formStorageService.ts` | 500 ms debounced, encrypted, locale-keyed |
| Shared logic alias | `vite.config.ts`, `tsconfig.app.json` | Resolves package directly to `../Shared/src/index.ts` |

## CONVENTIONS

- Use `<script setup lang="ts">` and strict TypeScript; avoid Node ambient types in browser code.
- Keep input groups as Personal Profile, Assets, Income and Expenses, and Advanced Options.
- Advanced Options owns plan end age and property, savings, mortgage, super, and inflation rates.
- Keep AU/KR routes and locale behavior aligned. Root asset paths must work on nested routes such as `/kr/retirementplanner`.
- Unit tests are colocated in `src/**/__tests__`; `tests/e2e` belongs to Playwright.
- Validate algorithm changes in `Shared` tests or add targeted Frontend regression tests around the UI integration.

## ANTI-PATTERNS

- Keep `src/utils/calculations` as thin compatibility re-exports; importing from them must behave like importing `shared-calculations`.
- Do not put financial data in URLs. The planner ignores query parameters and fragments; the share-link feature was removed.
- Do not rely on `npm run lint` or `build:analyze`; lint is not configured and the analyzer plugin is disabled.

## COMMANDS

```powershell
npm run dev --workspace Frontend
npm run build --workspace Frontend
npm run test:run --workspace Frontend
npm run test:coverage --workspace Frontend
npm run test:e2e --workspace Frontend
```
