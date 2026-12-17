# Code0 activity log

## 1. Architecture and incident lifecycle

**Task.** Explain the frontend and backend architecture, trace a reported incident to MongoDB, and describe account isolation and the automated monitor. The prompt asked Code0 to cite the implementation without editing it.

**How Code0 helped.** It connected the [React form](../src/client/Editor.tsx) and [request helper](../src/client/api.ts) to the [Express handlers](../src/server/app.ts). It highlighted two distinct checks: the session identifies the account, and the report handler verifies that every selected service belongs to that account. It also identified the monitor's active incident key, which prevents repeated failures from creating duplicate open incidents.

**Verification against [64434f7](https://github.com/Prathemsh-Coder/IncidentIQ/tree/64434f7).** The following checks were run separately from Code0 with Codex assistance:

- Inspected the [workspace schemas](../src/server/models.ts), [authentication code](../src/server/auth.ts) and registered Mongoose collection names. The two workspace collections are not the entire data model: authentication adds `accounts` and `sessions`. The browser stores and sends the HttpOnly cookie; client-side JavaScript cannot read its value.
- Ran `npm test`: all nine tests passed. The [isolation test](../src/server/auth.test.ts) confirmed that a second account cannot report against a foreign service (422) or update a foreign incident (404). The [monitor test](../src/server/app.test.ts) confirmed that three consecutive failures open one automatic P0 and two successes resolve it without closing a manual report.
- Ran `npm run test:browser` with Edge. The build and browser test passed, including reporting, resolution, reload, search and demo recovery.

**Outcome.** Corrected the architecture summary and confirmed the main workflow without changing runtime behavior.

## How to start in VS Code

Open the IncidentIQ root folder. Use Ctrl+Shift+P → **CodeZero: Sign In**, then **Code Zero: Add a Repository to Your Team's Graph**. Choose just this repository. Check **Code Zero: Show Indexing Status** and open **CodeZero: Chat**. If needed, choose an authenticated provider or **CodeZero: Connect OpenRouter**. After a large change, use **Code Zero: Re-index a Repository**. Run the prompts separately, not in a different AI chat.

## Follow-up ideas (not completed activities)

1. **Backend review.** Review the Express routes, Mongoose indexes and session handling. Rank three concrete reliability or data consistency issues, cite the code and suggest one reproducible check per finding. Do not edit files.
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
