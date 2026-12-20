# Financial Planner

This is a full-stack financial planner web application.

See the live financial planner site: https://retire.moneystock.net/retirementplanner

## Project Structure
- `Frontend/` — Vue 3 + TypeScript (Vite)
- `Backend/` — ASP.NET Core Web API + C# (Currently not being used)

---

## Setup Instructions

### Prerequisites
- Node.js (v18+ recommended)
- .NET 8 SDK
- SQL Server (local or cloud)

---

## Frontend Setup

1. Open a terminal in the `Frontend` folder.
2. Install dependencies:
   ```sh
   npm install
   ```
3. Start the development server:
   ```sh
   npm run dev
   ```
4. Access the app at [http://localhost:5173](http://localhost:5173)

---

## Backend Setup

1. Open a terminal in the `Backend` folder.
2. Restore NuGet packages:
   ```sh
   dotnet restore
   ```
3. Update the SQL Server connection string in `appsettings.json` if needed.
4. Run EF Core migrations to create the database:
   ```sh
   dotnet ef database update
   ```
5. Start the backend server:
   ```sh
   dotnet run
   ```
6. API docs available at [https://localhost:5001/swagger](https://localhost:5001/swagger)

---

## Features
- User authentication (login/register)
- Input and visualization of assets, salary, and expenses
- Interactive net wealth chart
- Profile and settings management
- Responsive design
- **No financial data in links**: query parameters and fragments are ignored and removed when the page loads (the share-link feature was removed)

---

## URLs and privacy

The planner does not read anything from the address bar. Query parameters and fragments are ignored and removed when the page loads, so a link can never carry financial data. The earlier share-link feature and the `?currentAge=...` parameters were removed for this reason; an old share link opens the planner with the data already stored in that browser, or with the defaults.

---

## MCP Server (Claude / AI Integration)

The `retirement-planner-mcp` package exposes the financial planning calculations as an [MCP](https://modelcontextprotocol.io) server so Claude Desktop, Cursor, or any MCP-compatible AI client can run retirement projections directly.

**Install in Claude Desktop** — add to `claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "retirement-planner": {
      "command": "npx",
      "args": ["-y", "retirement-planner-mcp"]
    }
  }
}
```

See [`MCP/README.md`](MCP/README.md) for full setup instructions, tool reference, and input schema.

---

## Code Quality
- ESLint and Prettier for frontend
- Swagger for backend API documentation

---

## Deployment
- Build frontend: `npm run build`
- Publish backend: `dotnet publish -c Release`
- Deploy to your preferred cloud or hosting provider

---

## License
MIT
