# IncidentIQ

A MERN incident tracker for teams handling service outages. Monitor public HTTPS endpoints, investigate failures and see which services still need attention after a recovery.

**[Open the live demo](https://incidentiq-67x4.onrender.com/)** · [Check API and database readiness](https://incidentiq-67x4.onrender.com/healthz)

Choose **Create account** and select **Include fictional services and incidents** to explore the dashboard. To try automatic incident creation without affecting a real app, follow the [outage and recovery walkthrough](#demo-trigger-and-recover-from-an-outage).

The [free Render service](https://render.com/docs/free) can sleep after 15 minutes without incoming traffic. The first visit may take about a minute to load. Scheduled checks pause while the service sleeps.

![IncidentIQ overview showing sample incidents, service health and activity](./docs/overview.png)

## Run locally

Use Node.js 22.20+ and npm. From the repository root:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. The first launch downloads the MongoDB server binary (about 882 MB on Windows in testing). Wait for the API to report readiness and refresh if necessary. No API key, Atlas account, MCP, Docker or separate MongoDB installation is required.

- **Local default:** a real MongoDB process runs on loopback. WiredTiger persists data in the Git-ignored `.data/` directory. Local writes wait for MongoDB's journal so a restart immediately after saving preserves the change.
- **Existing MongoDB or Atlas:** set `MONGODB_URI` in a local `.env`. Follow the [Atlas setup and connection check](./docs/atlas.md). Restart the API after changing databases. Accounts and records are not copied between databases.
- **Built preview:** stop development with Ctrl+C, run `npm run build`, then `npm start`. Open http://127.0.0.1:4100. Run only one app instance per local data directory. The default API port is 4100.

## Create a workspace

Choose **Create account**, enter an email and a unique password of 10–128 characters, and optionally select **Include fictional services and incidents**. Leave it unchecked for an empty workspace. The dashboard uses records from the signed-in account, including the seven-day chart grouped by local calendar day.

![IncidentIQ sign-in screen](./docs/sign-in.png)

## Demo: trigger and recover from an outage

1. Under **Services → Add service**, name a service Demo API and select **Local demo API**. If already configured, use its existing controls.
2. Click **Simulate outage**. The local test endpoint now returns HTTP 503. Click **Check now** twice to reach three failed checks without waiting for the scheduler.
3. Look for one P0 in **Incidents**. More failures do not duplicate it. Go back to **Services**, click **Restore demo API**, then **Check now**. Two successful checks resolve only this automated incident. Inspect its timeline under **Incidents → Resolved**.

![Monitor after three HTTP 503s and two recovery checks](./docs/monitor.png)

The outage is simulated; the HTTP requests, timings and database writes are real. The [monitor](./src/server/monitor.ts) checks once a minute with a five-second deadline. Green bars indicate HTTP 2xx, red indicates a failure and grey means no sample. The percentage counts successful probes among the last 60 checks, including manual demo checks, not time-based uptime. A passing check and an open incident can coexist during recovery.

## Monitor your own apps

1. Open **Services → Add service** and enter a service name.
2. Keep **Website or API URL** selected. Paste a public, read-only HTTPS health URL you manage, such as `https://api.example.com/health`.
3. Choose **Test connection** to see the HTTP status and latency. This optional preview leaves check history and incidents untouched.
4. Choose **Add service**. The first sample appears after the next scheduled check. Repeat for each app without changing server settings or restarting.

![Register a health endpoint from the Add service dialog](./docs/add-service.png)

Each workspace stores its own URLs and results. Use a public IPv4 hostname and the standard HTTPS port. Omit credentials, tokens, query strings and fragments. The server checks DNS on each probe, pins the destination IP and ignores redirects. It accepts HTTP 2xx within five seconds and ignores the response body. Only the local demo supports simulated outages.

Operators can optionally set `MONITOR_URLS` to a comma-separated list of suggestions visible to all signed-in users. Keep older monitors in this list if they were created before direct URL registration. Removing a suggestion pauses those legacy monitors. New registrations run independently of this list.

**Reading the results:** Manual services do not send requests. Demo checks use a simulated local endpoint. HTTPS checks reach the configured remote app. **None open** means no unresolved incidents, not proof of availability. The latest probe can fail before the third failure creates an incident. A result older than 150 seconds is marked stale.

## Manual incident walkthrough

1. In **Services**, add a service called Billing and choose **Manual reporting only**. Go to **Overview** and report a P0 incident for Billing. The service now shows **Outage**.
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
| GET /api/services | Paged service summaries; `health=1` adds active counts and health, `checks=1` includes check history |
| POST /api/services | Add a manual service, demo or public HTTPS monitor (20 requests/minute per IP) |
| GET /api/monitor | List presets, the current account's monitors and demo state. Use `checks=1` for probe history. |
| POST /api/monitor/preview | Test one public HTTPS endpoint without changing check history (10 requests/minute per IP) |
| GET /api/monitor/demo/health | Internal demo target, requires a process-only key |
| POST /api/monitor/demo | Set the demo state with a boolean `down` field and run one check |
| GET /api/overview | Workspace totals and daily counts. Send `days` as eight comma-separated local midnight timestamps in milliseconds. |
| GET /api/incidents | Paged summaries without timelines. Filter by `status`, `severity` and literal search text `q`. |
| GET /api/incidents/:id | One account-owned incident with full timeline |
| GET /api/activity | Five recent timeline events for the signed-in account |
| POST /api/incidents | Report an incident with title, owner, severity, service IDs and a note |
| POST /api/incidents/:id/updates | Send `expectedStatus` (the status seen when opening the editor), `status` and `note`. A stale status returns 409; a missing expected status returns 400. |

For example, send `{"expectedStatus":"Reported","status":"Investigating","note":"Checking logs"}` to advance a report. To add a note without moving it, send the same current value in both status fields. Resolved incidents are read-only.

If another editor changes the status, select **Review latest incident** to reload its history without losing your draft. No update is resubmitted automatically. If the incident is now resolved, the unsaved text remains available to copy.

Incident and service lists accept a `limit` of 1–100. Pass the `X-Next-Cursor` response header as the next request's `after` parameter until that header is absent. Reports are ordered by creation date, then ID; services use descending ID. The dashboard previews five active incidents and six services. Its totals cover the entire account, not just these previews. The full lists start with 25 records; search and filters apply before pagination.

The UI fetches full timelines only when opened. Once a timeline reaches 500 events, additional same-status notes return 409, but status changes and automatic recovery remain available. Existing events are never silently discarded.

Service health is derived from all open incidents, not stored separately. An open P0 takes precedence over lower severities. Average resolution is the mean time from report to resolution across closed incidents, rounded to minutes. Unknown references, malformed requests and invalid transitions return JSON errors.

If registration reports that the account was created but setup failed, sign in with the same credentials. Pending sample writes resume using stable IDs instead of inserting duplicates.

## Verification

- `npm test`: Node test runner + Supertest with disposable MongoDB databases. Covers sessions, logout, account isolation, optional samples, validation, transition rules, overlapping incidents, probe history limits, outage deduplication and recovery. The [restart test](./src/server/restart.test.ts) stops local MongoDB immediately after recovery and reopens the same temporary database to verify the resolution and timeline.
- `npm run build`: TypeScript checks and Vite production build.
- `npx playwright install chromium` then `npm run test:browser`: builds the app and exercises reporting, resolution and search at a mobile viewport using an isolated server and database. Alternatively, in PowerShell set `$env:BROWSER_CHANNEL="msedge"` to use installed Microsoft Edge.

## AI-assisted development

Codex assisted with scaffolding, implementation, testing and documentation. The [Code0 activity log](./docs/code0.md) distinguishes the extension's suggestions from the checks performed against the repository.

1. **Architecture and incident lifecycle.** Code0 traced a report from React to MongoDB and explained account isolation and automatic recovery. Checking the registered Mongoose models corrected an omission: the app uses two authentication collections as well as two workspace collections. Nine API tests and the browser workflow passed, including cross-account rejection and automated recovery. This was a read-only review; no application code changed.
2. **Backend reliability review.** Code0 identified five risks in registration, monitoring, shutdown, timeline growth and list responses. The implementation now resumes interrupted setup, drains work before disconnecting, limits note growth and pages summaries. Tests injected three registration failures, delayed a probe and an HTTP write, and fetched 10,000 records without duplicates or omissions. The scheduler still requires a single designated instance.
3. **Testing and debugging.** Code0 suggested competing updates, a full monitor timeline and logout across devices. Two stale editors reproduced a duplicate transition. The fix checks the editor's original status before saving. Tests verified one winner, preservation of all prior events on recovery, and that logging out one session leaves the other signed in. All 18 backend tests and the two-tab browser workflow passed.
4. **Frontend review.** Code0 identified repeated full-list downloads, hard-to-recover conflicts and inaccessible check details. The UI now loads pages on demand, keeps drafts during conflict review, and provides inline validation and keyboard-readable history. An Edge test with 120 incidents verified one initial list request, a second page only on demand and a search result beyond those pages. The same test checked two-tab recovery and all 60 monitor records at a 360px viewport.

## Known limitations

Each account has one private workspace. Owner is a text label, not a permission system. No email verification, password reset or outbound notifications. Use one API instance for the demo. Set `MONITOR_ENABLED=false` to disable scheduling on other processes; this is not a distributed lock. Rate limits and in-flight checks are process-local. No probes run while the process sleeps. Demo state persists until changed. The app checks that destinations are public but does not verify domain ownership. Only monitor endpoints you have permission to check.

Overview and Services refresh every 15 seconds when a monitor is configured, the tab is visible and no editor is open. Incident history uses manual refresh to avoid resetting a longer list while browsing. The weekly chart uses the browser's local day boundaries. The account-wide aggregates and literal substring search are intended for small workspaces; larger workloads may need precomputed metrics, a search index and durable job scheduling.
