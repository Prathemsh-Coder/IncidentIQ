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

## How to start in VS Code

Open the IncidentIQ root folder. Use Ctrl+Shift+P → **CodeZero: Sign In**, then **Code Zero: Add a Repository to Your Team's Graph**. Choose just this repository. Check **Code Zero: Show Indexing Status** and open **CodeZero: Chat**. If needed, choose an authenticated provider or **CodeZero: Connect OpenRouter**. After a large change, use **Code Zero: Re-index a Repository**. Run the prompts separately, not in a different AI chat.

## Follow-up ideas (not completed activities)

2. **Check the monitor.** Trace failed, failed, passed, failed, failed, failed, failed, passed, passed in the monitor. Predict which checks create and resolve an incident. Explain what happens to a manual P2 on the same service. Find the closest test and identify a gap. Do not edit files.
3. **Design a regression test.** Inspect the incident update route. Distinguish an intentional same-status note from a stale update. Propose one small Supertest test for a missing edge case using the existing fixtures. Show a proposed diff only.
4. **Review the UI.** Trace an expired session from an API 401 through React. Identify a confusing state or accessibility problem in the sign-in or incident form. Propose one small change and an exact browser check. Do not edit files.

## Independent checks to run after each response

1. Inspect the [route](../src/server/app.ts) and [models](../src/server/models.ts); run `node --test src/server/auth.test.ts`. Verify the two-account assertions rather than relying on the UI alone.
2. Compare the prediction with [the monitor](../src/server/monitor.ts), run `node --test src/server/app.test.ts` and reproduce recovery via Services. Count the checks including the simulated outage and restore buttons.
3. Read the proposed diff. Confirm it tests a new case, not a copy. Run the relevant test before and after any agreed change and retain the output.
4. Reproduce the issue in the browser. Check keyboard navigation and the mobile layout before accepting a change. Run `npm run test:browser`.

## Record each real activity

For each of 3–5 actual sessions, summarize the task, Code0's specific suggestion, what you accepted or rejected and why, the independent check you performed, and the observed result. Link a test or commit when useful. Summarize the completed activities in the README before submission.
