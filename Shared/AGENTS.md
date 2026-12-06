# SHARED CALCULATIONS GUIDE

## OVERVIEW

Canonical TypeScript package for financial projections, optimization, types, and country-specific tax/pension policy.

## STRUCTURE

```text
src/
├── calculations/  # Projection pipeline and expense optimization
├── countries/     # AU/KR retirement config, pension, tax
├── services/      # Country-routed pension facade
├── utils/         # Shared tax facade
├── types.ts       # FinancialProfile and projection contracts
└── index.ts       # Public package surface
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Full projection | `src/calculations/financialPlanOrchestrator.ts` | Coordinates yearly stages |
| Asset balances | `src/calculations/assetGrowthCalculator.ts` | Property, savings, mortgage, super |
| Income/tax/super | `src/calculations/incomeCalculator.ts` | Gross package semantics |
| Expense handling | `src/calculations/expenseProcessor.ts` | Inflation and life events |
| Expense optimization | `src/calculations/expenseOptimizer.ts`, `expenseToZeroNetWorthOrchestrator.ts` | Near-zero terminal wealth |
| Country extension | `src/countries/{au,kr}/` | Keep config, pension, and tax cohesive |

## CONVENTIONS

- Treat exported types and `src/index.ts` as public API; update consumers and tests for contract changes.
- Preserve Node16 ESM import specifiers with `.js` suffixes in TypeScript source.
- Model rates as decimals and money as annual dollar values unless the type explicitly says otherwise.
- Keep country-neutral orchestration separate from AU/KR policy implementations.
- Preserve first-year rules: initial balances are not grown and first-year cash-flow timing is intentional.
- Prefer pure functions and explicit intermediate values; projections are sensitive to operation order.

## ANTI-PATTERNS

- Do not silently change rounding, inflation timing, pension age, or gross-income semantics.
- Do not add country conditionals throughout core calculations; extend country config/services instead.

## COMMANDS

```powershell
npm run typecheck --workspace Shared
npm run build --workspace Shared
```

## NOTES

- Frontend resolves this package directly to `Shared/src/index.ts`; a Frontend build exercises source integration without prebuilding Shared.
- Shared has no dedicated test suite. Run relevant Frontend Vitest regressions as consumer integration checks after algorithm changes.
- MCP tools import Shared, but legacy same-named calculation files still exist under MCP and can mislead searches.
