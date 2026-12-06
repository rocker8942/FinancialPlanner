# MCP SERVER GUIDE

## OVERVIEW

Node stdio MCP server exposing retirement projection and expense optimization tools with Zod-validated inputs.

## STRUCTURE

```text
src/
├── index.ts   # Server bootstrap, schemas, tool registration
├── tools/     # Tool adapters and response shaping
└── calculations/  # Legacy duplicate implementations; not preferred
```

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Input/tool contract | `src/index.ts` | `financialProfileSchema`, registration, errors |
| Retirement result | `src/tools/calculateRetirementPlan.ts` | Delegates to shared calculation API |
| Optimization result | `src/tools/optimizeExpense.ts` | Detailed and quick estimates |
| Package executable | `package.json` | `dist/bundle.cjs`, Node 18 bundle target |

## CONVENTIONS

- Keep stdout reserved for MCP protocol traffic; operational messages belong on stderr.
- Validate external inputs with Zod before casting to `FinancialProfile`.
- Return tool errors with `isError: true` and concise text content.
- Keep tool responses JSON-serializable and stable; schema/field changes are API changes.
- Keep tool adapters importing models and algorithms from `shared-calculations`; legacy local modules are not the tool path.
- Preserve `.js` import suffixes for Node16 ESM compilation.

## ANTI-PATTERNS

- Do not write logs or banners to stdout.
- Do not expose internal stack traces or non-serializable errors in tool responses.

## COMMANDS

```powershell
npm run typecheck --workspace MCP
npm run build --workspace MCP
npm run bundle --workspace MCP
npm run mcp-server --workspace MCP
```

## NOTES

- `.mcp.json` uses an absolute Windows workspace path; update it if the repository moves.
- Bundle output is CommonJS with a Node shebang even though package source is ESM.
