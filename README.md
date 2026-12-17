# IncidentIQ

A small MERN incident tracker for a team handling production outages. Record affected services, follow the investigation and see which services still need attention when an incident closes.

![IncidentIQ overview showing sample incidents, service health and activity](./docs/overview.png)

## Run locally

Use Node.js 22.20+ and npm. From the repository root:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. The first launch downloads the MongoDB server binary (about 882 MB on Windows in testing). Wait for the API to report readiness and refresh if necessary. No API key, Atlas account, MCP, Docker or separate MongoDB installation is required.

- **Local default:** a real MongoDB process runs on loopback. WiredTiger persists data in the Git-ignored `.data/` directory. On first use, an empty local service catalog gets fictional demo data.
- **Existing MongoDB or Atlas:** copy [.env.example](./.env.example) to `.env` and set `MONGODB_URI` to a dedicated database URI including the database name. External databases are not seeded. Create a service first. Keep credentials out of Git.
- **Built preview:** stop development with Ctrl+C, run `npm run build`, then `npm start`. Open http://127.0.0.1:4100. Run only one app instance per local data directory. The default API port is 4100.

## Try a recovery

1. In **Services**, add a service called Billing. Go to **Overview** and report a P0 incident for Billing. The service now shows **Outage**.
2. Report a P2 incident for the same service. Open the P0 incident and record each step: Reported → Investigating → Identified → Monitoring → Resolved. Save a note at each step. You can also add a note without moving forward.
3. Billing now shows **Degraded**, not **Operational**: the P2 is still open. Resolve it to restore normal status. Search for Billing under **Incidents** and filter by **Resolved** to inspect the timeline.

## Architecture

React + Vite → Express 5 on Node.js → Mongoose → MongoDB. The client and server use TypeScript and share [domain rules](./src/domain.ts). Zod validates incoming requests. The [API](./src/server/app.ts) stores service references and embeds the history in each incident, so status and timeline can change in one conditional document update. A unique index enforces case-insensitive service names.

| Endpoint | Behavior |
| --- | --- |
| GET /api/services | List services alphabetically |
| POST /api/services | Add a named service |
| GET /api/incidents | List newest reports first, including history |
| POST /api/incidents | Report an incident with title, owner, severity, service IDs and a note |
| POST /api/incidents/:id/updates | Append a note with the current or next status; resolved incidents are read-only |

Service health is derived from all open incidents, not stored separately. An open P0 takes precedence over lower severities. Average resolution is the mean time from report to resolution across closed incidents, rounded to minutes. Unknown references, malformed requests and invalid transitions return JSON errors.

## Verification

- `npm test`: Node test runner + Supertest with a disposable MongoDB database. Covers validation, duplicate service names, missing IDs, transition rules, persistence and overlapping incidents.
- `npm run build`: TypeScript checks and Vite production build.
- `npx playwright install chromium` then `npm run test:browser`: builds the app and exercises reporting, resolution and search at a mobile viewport using an isolated server and database. Alternatively, in PowerShell set `$env:BROWSER_CHANNEL="msedge"` to use installed Microsoft Edge.

## AI-assisted development

Codex assisted with initial scaffolding, API and interface implementation, tests and documentation. Code0 activities have not yet been completed. The [development worksheet](./docs/code0.md) lists candidate tasks, not evidence of completed work.

## Known limitations

This is a local, single-workspace demo. There is no authentication or access control; do not expose it publicly or use sensitive data. Service health reflects manually reported incidents, not automated probes. The client loads full histories and refreshes on writes or manual refresh. Large datasets would need pagination and server-side summaries.
