# Code0 activity log

## 1. Architecture and incident lifecycle

**Task.** Explain the frontend and backend architecture, trace a reported incident to MongoDB, and describe account isolation and the automated monitor. The prompt asked Code0 to cite the implementation without editing it.

**How Code0 helped.** It connected the [React form](../src/client/Editor.tsx) and [request helper](../src/client/api.ts) to the [Express handlers](../src/server/app.ts). It highlighted two distinct checks: the session identifies the account, and the report handler verifies that every selected service belongs to that account. It also identified the monitor's active incident key, which prevents repeated failures from creating duplicate open incidents.

**Verification against [64434f7](https://github.com/Prathemsh-Coder/IncidentIQ/tree/64434f7).** The following checks were run separately from Code0 with Codex assistance:

- Inspected the [workspace schemas](../src/server/models.ts), [authentication code](../src/server/auth.ts) and registered Mongoose collection names. The two workspace collections are not the entire data model: authentication adds `accounts` and `sessions`. The browser stores and sends the HttpOnly cookie; client-side JavaScript cannot read its value.
- Ran `npm test`: all nine tests passed. The [isolation test](../src/server/auth.test.ts) confirmed that a second account cannot report against a foreign service (422) or update a foreign incident (404). The [monitor test](../src/server/app.test.ts) confirmed that three consecutive failures open one automatic P0 and two successes resolve it without closing a manual report.
- Ran `npm run test:browser` with Edge. The build and browser test passed, including reporting, resolution, reload, search and demo recovery.

**Outcome.** Corrected the architecture summary and confirmed the main workflow without changing runtime behavior.

## 2. Backend reliability review

**Task.** Ask Code0 to rank five concrete backend risks, describe failure scenarios and suggest independent checks without editing the project. The findings were reviewed against [53ae7e8](https://github.com/Prathemsh-Coder/IncidentIQ/tree/53ae7e8). Code0 supplied the review, not the implementation. Codex assisted with the changes and verification.

| Finding | Decision and verification |
| --- | --- |
| Multiple schedulers | The in-memory guard is process-local. Keep one scheduler and allow other processes to disable it. Overlapping cycles on the same process are skipped. No distributed lease or multi-replica guarantee is claimed. |
| Unbounded timeline | Reject extra same-status notes once the timeline has 500 entries rather than silently deleting old notes. A test filled the timeline with 1,000-character notes, checked the 409 response, completed all four transitions and verified the first entry was intact. |
| Interrupted registration | Choose retryable setup over transactions so standalone MongoDB remains supported. Failures before the service batch, incident batch and session creation each produced a 503 and no authenticated session. Signing in resumed setup, yielding exactly six sample services and ten incidents per account. This is recovery, not rollback. |
| Disconnect during shutdown | Reject new work with 503 and wait for the scheduler and HTTP requests before disconnecting. A test held a real HTTP probe and a delayed write open, invoked the drain function and confirmed both results were saved. The process has a 20-second deadline; the test exercised the drain function, not an OS signal. |
| Large responses | Cap pages at 100 using an indexed account ID and record ID, with separate timeline detail and optional check history. A fixture with 10,000 equal timestamps returned every ID exactly once across 100 pages. This bounds each response, not total client memory. |

**Outcome.** [Registration changes](https://github.com/Prathemsh-Coder/IncidentIQ/commit/8a7c00d) and [API, client and test changes](https://github.com/Prathemsh-Coder/IncidentIQ/commit/6c799e6). All 15 API/integration tests passed with disposable MongoDB databases, as did the TypeScript/Vite build and Edge browser workflow. See the [registration tests](../src/server/auth.test.ts) and [API tests](../src/server/app.test.ts).

## 3. Testing and debugging

**Task.** Ask Code0 to identify three scenarios not covered by the existing sequential tests and propose Supertest cases. Code0 suggested competing transitions, recovery at the note limit and independent logouts. The proposed assertions were checked against the application's rules before adapting them with Codex.

**What the checks showed:**

1. **Stale transitions.** On [85fafcb](https://github.com/Prathemsh-Coder/IncidentIQ/tree/85fafcb), two editors read Reported. When the second request arrived after the first committed, both returned 200 and the timeline showed Investigating twice. A parallel-only test could miss that ordering. The [editor](../src/client/Editor.tsx) now sends its original status, and the [API](../src/server/app.ts) checks it again in the atomic write. The [regression test](../src/server/app.test.ts) reverses submission order, checks for one 200 and one 409, retries after the winning write, and confirms that an intentional same-status note still succeeds.
2. **Recovery at the note limit.** Code0 suggested trimming the timeline to 500. That would discard the original report. The limit applies to adding notes, not to completing a transition. The test fills the timeline to 500, verifies an extra note is rejected, then checks that recovery appends event 501 exactly once. The resolution timestamp matches the recovery event and the active monitor key is removed.
3. **Independent logouts.** The correct session count for two signed-in devices is two before logout and one afterward. The [session test](../src/server/auth.test.ts) checks those counts, confirms replaying the revoked cookie returns 401, and verifies the other device can still read its account and incidents.

**Outcome.** [Fix and tests](https://github.com/Prathemsh-Coder/IncidentIQ/commit/d8baa74). All 18 backend tests passed with disposable MongoDB databases. The production build and [Edge browser workflow](../src/server/browser.test.ts) passed. Two tabs opened the same incident; the stale tab showed a conflict and kept its unsaved text.

## 4. Frontend performance, feedback and accessibility

**Task.** Review the React workspace for unnecessary requests, stale edits, form feedback, accessibility and maintainability. Code0 proposed five improvements. Codex assisted with implementation and verification outside the extension.

**What changed.** The old client followed every cursor before rendering. Simply showing the first page would have made the dashboard totals incorrect. The [workspace routes](../src/server/workspace.ts) now compute account-wide metrics and apply filters before pagination. The [refresh hooks](../src/client/useWorkspace.ts) cancel superseded requests. Separate [list components](../src/client/Lists.tsx) and [form fields](../src/client/Fields.tsx) keep the navigation shell independent of form state.

Code0 correctly identified a missing conflict-recovery action. The draft already survived a rejected save, but closing the editor to reopen the incident lost it. **Review latest incident** now fetches the new status and timeline in place. The user reviews the draft before choosing whether to submit it. For monitor accessibility, the visual strip is paired with an expandable table rather than turning 60 tiny bars into permanent tab stops.

**Independent checks.** The [API tests](../src/server/app.test.ts) checked account totals, service health, validation, filtering and pagination against 10,000 records. The [browser test](../src/server/browser.test.ts) used an isolated MongoDB database and Edge:

- With 120 incidents, the first list request displayed 25 rows. The second request followed a cursor only after **Load more**. Searching found an older report. The dashboard showed 113 open reports while rendering five.
- Delayed one refresh, triggered another and observed cancellation of the earlier request. Demo checks on Services did not fetch the incident list or recent activity.
- Verified that a stale tab could show the newer timeline and keep its draft. A duplicate form submission produced one report request.
- Checked blank and overlong fields, a simulated network failure and interrupted registration. Verified the seven chart labels with keyboard navigation and opened a 60-row monitor history at 360px without page overflow.

**Outcome.** [Server changes](https://github.com/Prathemsh-Coder/IncidentIQ/commit/8d13272) and [UI changes](https://github.com/Prathemsh-Coder/IncidentIQ/commit/c4b7fe4). The production build, 18 backend tests and browser workflow passed. No render-time speedup is claimed; network requests and user-visible behavior were measured, not React profiler timings.
