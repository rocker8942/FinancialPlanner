# PROJECT KNOWLEDGE BASE

**Generated:** 2026-07-03
**Commit:** d4156c1
**Branch:** master

## OVERVIEW

Financial planning workspace with a Vue 3 browser app, a canonical TypeScript calculation library, an MCP server, and a currently dormant ASP.NET Core API. The active web planner calculates locally and persists encrypted profiles in browser storage.

## STRUCTURE

```text
FinancialPlanner/
├── Frontend/   # Vue/Vite UI; live planner runtime
├── Shared/     # Canonical TypeScript financial algorithms and country rules
├── MCP/        # Stdio tools backed by shared calculations
├── Backend/    # .NET 8 API, SQL Server persistence, dormant JWT flow
└── azure-pipelines.yml  # Frontend-only build and IIS deployment
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Planner screen flow | `Frontend/src/views/HomeView.vue` | Input -> calculation -> summary/chart |
| Profile input | `Frontend/src/components/AssetInputFormRefactored.vue` | Composes grouped forms; emits complete profile |
| Financial algorithms | `Shared/src/calculations/` | Preferred source of business-logic changes |
| Country tax/pension rules | `Shared/src/countries/{au,kr}/` | Config, pension, and tax implementations |
| Browser persistence | `Frontend/src/services/formStorageService.ts`, `Frontend/src/utils/encryption.ts` | Locale-keyed and encrypted |
| MCP contracts | `MCP/src/index.ts`, `MCP/src/tools/` | Zod schemas and two stdio tools |
| API composition | `Backend/Program.cs` | JWT, EF Core, Swagger, controllers |
| CI/deploy | `azure-pipelines.yml`, `Frontend/public/web.config` | Frontend only; IIS SPA fallback |

## CODE MAP

| Symbol | Type | Location | Role |
|---|---|---|---|
| `calculateFinancialPlanModular` | function | `Shared/src/calculations/financialPlanOrchestrator.ts` | Projection coordinator |
| `optimizeExpenseToZeroNetWorth` | function | `Shared/src/calculations/expenseToZeroNetWorthOrchestrator.ts` | End-wealth expense optimizer |
| `HomeView` | view | `Frontend/src/views/HomeView.vue` | Active planner coordinator |
| `AssetInputFormRefactored` | component | `Frontend/src/components/AssetInputFormRefactored.vue` | Profile construction and autosave boundary |
| `NetWealthChart` | component | `Frontend/src/components/NetWealthChart.vue` | ECharts projection visualization |
| `financialProfileSchema` | Zod schema | `MCP/src/index.ts` | MCP input contract |
| `FinancialCalculationService` | service | `Backend/Services/FinancialCalculationService.cs` | Separate backend projection engine |

## CONVENTIONS

- Use PowerShell commands on Windows; root npm workspaces are `Frontend`, `Shared`, and `MCP`.
- Keep source, classes, and methods small; favor readability and run relevant tests after edits.
- Add or change planner algorithms in `Shared`; Frontend calculation files are compatibility re-exports. MCP still contains legacy copies—do not assume all same-named modules are live.
- Income is gross package including tax and super. Disposable income subtracts super contribution, tax, and mortgage interest.
- Net financial assets combine net savings, mortgage impact, and superannuation. Expense optimization targets near-zero wealth at plan end.
- Authentication and Settings UI are dormant. Do not expose Settings or enforce auth without deliberately re-enabling the whole flow.
- Do not put financial data in URLs. The planner ignores query parameters and fragments; the share-link feature was removed.

## ANTI-PATTERNS

- Never delete files or folders; do not use deletion commands.
- Do not edit generated reports, coverage, `dist`, `bin`, `obj`, `*.tsbuildinfo`, or EF designer/snapshot files by hand.
- Do not add a new calculation copy when `Shared` can own the behavior.
- Do not treat `Backend/FinancialCalculationService.cs` as the live web planner path.
- Do not document or invoke a nonexistent lint script; ESLint/Prettier packages exist without repository scripts/config.
- Do not trust diagnostic-only Playwright specs as regression proof; some intentionally log without meaningful assertions.

## COMMANDS

```powershell
npm ci
```

## NOTES

- Frontend dev server: `http://localhost:5173`; Vite proxies `/api` to `https://localhost:60471`.
- Backend launch profile uses HTTPS `60471` and HTTP `60472`; older `5001` documentation is stale.
- Azure Pipelines installs/builds inside `Frontend` and deploys only `Frontend/dist`; backend and tests are outside CI.
- Root lockfile reflects the npm workspace. Nested package lockfiles may drift; verify before using package-local `npm ci`.
- `build:analyze` expects `dist/stats.html`, but the visualizer plugin is disabled.
