# BACKEND GUIDE

## OVERVIEW

.NET 8 ASP.NET Core API with EF Core SQL Server persistence and JWT authentication. It is currently outside the active unauthenticated web-planner path.

## STRUCTURE

```text
Controllers/  # Auth, profile persistence, financial-plan API
Data/         # AppDbContext and design-time factory
DTOs/         # Request/response contracts
Models/       # User and FinancialProfile entities
Services/     # JWT and separate backend calculation engine
Migrations/   # EF Core migration history and snapshot
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Composition/middleware | `Program.cs` | SQL Server, JWT, Swagger, controllers |
| Database model | `Data/AppDbContext.cs`, `Models/` | Code-first schema |
| Profile upsert | `Controllers/FinancialProfileController.cs` | Authorized per-user persistence |
| Backend plan | `Controllers/FinancialPlanController.cs` | Calls backend calculation service |
| Projection logic | `Services/FinancialCalculationService.cs` | Separate from live Frontend/Shared engine |
| Runtime ports | `Properties/launchSettings.json` | HTTPS 60471; HTTP 60472 |

## CONVENTIONS

- Keep nullable reference types enabled and use async EF Core APIs for request paths.
- Treat DTOs as API contracts; do not bind persistence entities directly to new external inputs.
- Add schema changes through EF migrations and review the generated migration plus snapshot.
- Supply connection strings and JWT secrets through environment/config overrides outside local development.
- If reviving the API, reconcile its financial algorithm and profile contract with Shared before wiring Frontend calls.

## ANTI-PATTERNS

- Do not assume backend projections power the current browser UI.
- Do not commit production credentials or reuse the local JWT key in deployment.
- Do not hand-edit migration designer files or `AppDbContextModelSnapshot.cs` to simulate a migration.
- Do not re-enable frontend auth routes independently of backend/session/product decisions.

## COMMANDS

```powershell
dotnet restore Backend/FinancialPlanner.Backend.csproj
dotnet build Backend/FinancialPlanner.Backend.sln
dotnet run --project Backend/FinancialPlanner.Backend.csproj
dotnet ef database update --project Backend/FinancialPlanner.Backend.csproj
dotnet ef migrations add <Name> --project Backend/FinancialPlanner.Backend.csproj
dotnet publish Backend/FinancialPlanner.Backend.csproj -c Release
```

## NOTES

- Swagger is available in Development.
- Azure Pipelines does not build, test, or deploy this project.
