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

- **Local default:** a real MongoDB process runs on loopback. WiredTiger persists data in the Git-ignored `.data/` directory.
- **Existing MongoDB or Atlas:** set `MONGODB_URI` in a local `.env`. Follow the [Atlas setup and connection check](./docs/atlas.md). Restart the API after changing databases. Accounts and records are not copied between databases.
- **Built preview:** stop development with Ctrl+C, run `npm run build`, then `npm start`. Open http://127.0.0.1:4100. Run only one app instance per local data directory. The default API port is 4100.

## Create a workspace

Choose **Create account**, enter an email and a unique password of 10–128 characters, and optionally select **Include fictional services and incidents**. Leave it unchecked for an empty workspace. The sign-in illustration is an example, not a live check. The dashboard uses records from the signed-in account, including the seven-day chart grouped by local calendar day.

![Sign-in screen with an illustrative recovery timeline](./docs/sign-in.png)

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

React + Vite → Express 5 on Node.js → Mongoose → MongoDB. The client and server use TypeScript and share [domain rules](./src/domain.ts). Zod validates incoming requests. The [API](./src/server/app.ts) stores service references and embeds the history in each incident, so status and timeline can change in one conditional document update.

[Authentication](./src/server/auth.ts) uses salted scrypt password hashes and a seven-day opaque session cookie (HttpOnly, SameSite=Lax, Secure in production). MongoDB stores a digest of the random session token. Logout deletes the session; requests check expiry even before MongoDB's TTL cleanup. Login and registration share a rate limit. Each account has its own service names, endpoint assignments, incidents and demo state. The server derives account identity from the session, never the submitted owner label.

Account data lives in `accounts`, `sessions`, `workspaceServices` and `workspaceIncidents`. Older, unowned local collections are preserved but not automatically assigned to a new user.

| Endpoint | Behavior |
| --- | --- |
| POST /api/auth/register | Create an account with email, password and optional boolean samples |
| POST /api/auth/login | Verify credentials and issue a session cookie |
| GET /api/auth/me | Return the signed-in email or 401 |
| POST /api/auth/logout | Revoke the session; send an empty JSON object |
| GET /healthz | Database connection readiness, 200 or 503 |
| GET /api/services | List services alphabetically |
| POST /api/services | Add a named service with an optional approved endpoint |
| GET /api/monitor | List approved targets and demo state |
| GET /api/monitor/demo/health | Internal demo target, requires a process-only key |
| POST /api/monitor/demo | Set the demo state with a boolean `down` field and run one check |
| GET /api/incidents | List newest reports first, including history |
| POST /api/incidents | Report an incident with title, owner, severity, service IDs and a note |
| POST /api/incidents/:id/updates | Append a note with the current or next status; resolved incidents are read-only |

Service health is derived from all open incidents, not stored separately. An open P0 takes precedence over lower severities. Average resolution is the mean time from report to resolution across closed incidents, rounded to minutes. Unknown references, malformed requests and invalid transitions return JSON errors.

## Verification

- `npm test`: Node test runner + Supertest with disposable MongoDB databases. Covers sessions, logout, account isolation, optional samples, validation, transition rules, overlapping incidents, probe history limits, outage deduplication and recovery.
- `npm run build`: TypeScript checks and Vite production build.
- `npx playwright install chromium` then `npm run test:browser`: builds the app and exercises reporting, resolution and search at a mobile viewport using an isolated server and database. Alternatively, in PowerShell set `$env:BROWSER_CHANNEL="msedge"` to use installed Microsoft Edge.

## AI-assisted development

Codex assisted with scaffolding, implementation, testing and documentation. The [Code0 activity log](./docs/code0.md) distinguishes the extension's suggestions from the checks performed against the repository.

1. **Architecture and incident lifecycle.** Code0 traced a report from React to MongoDB and explained account isolation and automatic recovery. Checking the registered Mongoose models corrected an omission: the app uses two authentication collections as well as two workspace collections. Nine API tests and the browser workflow passed, including cross-account rejection and automated recovery. This was a read-only review; no application code changed.

## Known limitations

Each account has one private workspace. Owner is a text label, not a shared team or permission system. No email verification, password reset or outbound notifications. Run a single API instance: the scheduler and rate limits are process-local. No probes run while the process is asleep. The demo state persists until changed. Removing an approved target pauses monitoring; restore it to resume automatic recovery. The client loads complete histories and polls every 15 seconds when a monitor is configured, the tab is visible and no editor is open. Larger deployments would need pagination, a shared job queue and retention policies.
