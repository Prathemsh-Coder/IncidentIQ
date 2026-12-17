# IncidentIQ

A MERN incident tracker for teams handling service outages. Monitor approved HTTP endpoints, investigate failures and see which services still need attention after a recovery.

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

## Demo: trigger and recover from an outage

1. Under **Services → Add service**, name a service Demo API and select **Local demo API**. If already configured, use its existing controls.
2. Click **Simulate outage**. The local test endpoint now returns HTTP 503. Click **Check now** twice to reach three failed checks without waiting for the scheduler.
3. Look for one P0 in **Incidents**. More failures do not duplicate it. Go back to **Services**, click **Restore demo API**, then **Check now**. Two successful checks resolve only this automated incident. Inspect its timeline under **Incidents → Resolved**.

![Monitor after three HTTP 503s and two recovery checks](./docs/monitor.png)

The outage is simulated; the HTTP requests, timings and database writes are real. The [monitor](./src/server/monitor.ts) checks once a minute with a five-second deadline. Green bars indicate HTTP 2xx, red indicates a failure and grey means no sample. The percentage counts successful probes among the last 60 checks, including manual demo checks, not time-based uptime. A passing check and an open incident can coexist during recovery.

**To monitor an endpoint you operate**, set `MONITOR_URLS` in `.env` to a comma-separated list of public HTTPS health URLs and restart. Pick a target when adding a service. Use a public IPv4 hostname, standard HTTPS port and a read-only path without credentials, tokens, query strings or fragments. The server checks the resolved address, pins it to the connection and does not follow redirects. Only the built-in demo endpoint supports fault injection.

## Manual incident walkthrough

1. In **Services**, add a service called Billing. Go to **Overview** and report a P0 incident for Billing. The service now shows **Outage**.
2. Report a P2 incident for the same service. Open the P0 incident and record each step: Reported → Investigating → Identified → Monitoring → Resolved. Save a note at each step. You can also add a note without moving forward.
3. Billing now shows **Degraded**, not **Operational**: the P2 is still open. Resolve it to restore normal status. Search for Billing under **Incidents** and filter by **Resolved** to inspect the timeline.

## Architecture

React + Vite → Express 5 on Node.js → Mongoose → MongoDB. The client and server use TypeScript and share [domain rules](./src/domain.ts). Zod validates incoming requests. The [API](./src/server/app.ts) stores service references and embeds the history in each incident, so status and timeline can change in one conditional document update. A unique index enforces case-insensitive service names.

| Endpoint | Behavior |
| --- | --- |
| GET /api/services | List services alphabetically |
| POST /api/services | Add a named service with an optional approved endpoint |
| GET /api/monitor | List approved targets and demo state |
| GET /api/monitor/demo/health | Local test target (200 or 503) |
| POST /api/monitor/demo | Set the demo state with a boolean `down` field and run one check |
| GET /api/incidents | List newest reports first, including history |
| POST /api/incidents | Report an incident with title, owner, severity, service IDs and a note |
| POST /api/incidents/:id/updates | Append a note with the current or next status; resolved incidents are read-only |

Service health is derived from all open incidents, not stored separately. An open P0 takes precedence over lower severities. Average resolution is the mean time from report to resolution across closed incidents, rounded to minutes. Unknown references, malformed requests and invalid transitions return JSON errors.

## Verification

- `npm test`: Node test runner + Supertest with a disposable MongoDB database. Covers validation, duplicate service names, missing IDs, transition rules, overlapping incidents, probe history limits, outage deduplication and recovery.
- `npm run build`: TypeScript checks and Vite production build.
- `npx playwright install chromium` then `npm run test:browser`: builds the app and exercises reporting, resolution and search at a mobile viewport using an isolated server and database. Alternatively, in PowerShell set `$env:BROWSER_CHANNEL="msedge"` to use installed Microsoft Edge.

## AI-assisted development

Codex assisted with initial scaffolding, API and interface implementation, tests and documentation. Code0 activities have not yet been completed. The [development worksheet](./docs/code0.md) lists candidate tasks, not evidence of completed work.

## Known limitations

This is a local, single-workspace demo. There is no authentication or access control; do not expose the running server publicly or use sensitive data. Run one scheduler instance. Checks stop with the server, and the demo target resets to healthy on restart. Removing an approved target pauses its checks; restore its configuration to resume recovery. The client loads full histories and polls every 15 seconds when a monitor is configured and the tab is visible with no editor open. Large datasets would need pagination and server-side summaries.
