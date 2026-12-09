# First Forge connection check

This branch is a development-only smoke screen. It does not yet persist claims or process Jira events. The placeholder app ID must be replaced by Forge registration exactly once. Do not commit tokens, passwords or credentials.

Prerequisites: Node.js 22, npm, Git, Forge CLI and an Atlassian developer account.

1. Check out feature/forge-foundation.
2. Run npm install, npm test, npm run build, and forge login.
3. Run forge register launch-proof once to register the app under your account. Do not re-register an existing app.
4. Run forge lint, then forge deploy.
5. Run forge install --demo-site or forge install for Confluence.
6. Connect Jira on the same site using forge install -p jira (if not already connected).
7. Open Confluence Apps > Launch Proof. Enter an existing Jira issue key and read its status and release IDs. Try a nonexistent issue and confirm it is unverified.
8. Report only site hostname, CLI version, nonsecret app ID and any redacted error messages.

Confluence is the required Atlassian app, Jira is optional in the manifest but needed for the product. The frontend now uses Forge Custom UI with React DOM to avoid the observed UI Kit hook runtime crash. Run npm run build before every deployment. Preserve the registered app ID in your local manifest when syncing changes; do not register the same app again.

Official documentation: https://developer.atlassian.com/platform/forge/cli-reference/register/ and https://developer.atlassian.com/platform/forge/build-an-app-compatible-with-confluence-and-jira/
