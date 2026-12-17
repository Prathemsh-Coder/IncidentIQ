# Code0 development worksheet

These are proposed activities, not claims of Code0 usage. Add only the IncidentIQ repository to Code0. Keep API keys, environment files, private code and personal information out of prompts and screenshots.

## Candidate prompts

1. **Trace the workflow.** Trace a report from the React dialog through the Express handler to MongoDB. Identify where validation happens and how an unknown service ID is handled. Do not edit files.
2. **Review a race condition.** Inspect the incident update route. What happens if two users submit the same next status? Distinguish a repeated note from a stale transition and propose a focused regression test.
3. **Improve the UI.** Suggest a way to keep the incident timeline visible after an update, using the saved API response. Explain how to prevent stale form state on the next update.
4. **Test health rules.** Suggest a test where one P0 affects two services and a P2 affects only one. Verify both services before and after resolution.

## Record each real activity

For each of 3–5 actual sessions, summarize the task, Code0's specific suggestion, what you accepted or rejected and why, the independent check you performed, and the observed result. Link a test or commit when useful. Summarize the completed activities in the README before submission.
