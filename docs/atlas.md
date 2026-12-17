# Connect IncidentIQ to MongoDB Atlas

This changes the database for the local application. It does not publish or deploy the app. The default local database works without Atlas.

1. Sign in to [Atlas](https://cloud.mongodb.com/). Use a dedicated project and choose a free cluster if available. Do not choose a paid tier unless you intend to pay.
2. Under Database Access, create a password-authenticated **database user** with just the `readWrite` role on the `incidentiq` database. This is separate from your Atlas login and your IncidentIQ account.
3. Add your current public IP in Network Access. Use a temporary entry if appropriate, not a global allow rule.
4. Select Connect → Drivers → Node.js. Copy the SRV URI into the project's local `.env`. Copy [.env.example](../.env.example) first only if no local file exists. Add the database name before the question mark, preserve Atlas's connection options and percent-encode special characters in the username/password. Use a single uncommented line:

   ```dotenv
   MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@YOUR-CLUSTER.mongodb.net/incidentiq?retryWrites=true&w=majority
   ```

5. Run `npm run check:atlas`. It requires the Atlas SRV format and database name above, pings the server, inserts and reads one temporary document in `connectionChecks`, then removes that document. An empty collection may remain. The command does not print the URI or silently test local MongoDB instead.
6. Restart the development process with `npm run dev`. Register a new workspace, add a service and reload. Verify the record in Atlas Data Explorer under `incidentiq.workspaceServices`. Existing local data stays on disk; changing back to the local connection restores the local view.

If connection fails, check whether the IP changed, the cluster is active, the database user has the correct role, and the encoded password is correct. Keep the URI out of screenshots, support messages, Code0 prompts and Git. Never prefix it with `VITE_`.

[Atlas getting started](https://www.mongodb.com/docs/atlas/getting-started/) · [Connection strings](https://www.mongodb.com/docs/manual/reference/connection-string/)
