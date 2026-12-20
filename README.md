# Launch Proof

Launch Proof helps product marketers catch stale customer promises before email handoff. It connects independently approved launch wording in Confluence to Jira release evidence. Rovo retrieves the approved wording for the selected claim, and Inbox Proof checks the uploaded email, including its subject and hidden preview.

## Try it

Open **Confluence → Apps → Launch Proof → Try the PDF slip** for a sample walkthrough. In an approved workspace, compare single and paired Jira slips, open a single-issue Rovo explanation, or copy a contingency handoff for the release team. Run Inbox Proof on the exact queued email at send time. See the [synthetic email fixtures](docs/judge-fixtures/) for examples.

## Development

Use Node.js 22 and run:

```sh
npm ci
npm ci --prefix static/frontend/inbox --ignore-scripts
npm test
npm run test:forge-runtime
npm run build
```

The build writes the Forge frontend to `static/frontend/dist`. The checked-in manifest has a placeholder app ID. Use the approved registered app ID when preparing a deployment.

## Judge quickstart

1. **No setup (about 2 minutes):** Confluence → Apps → Launch Proof → **Try the PDF slip**. Sample data only; Jira is not read or changed.
2. **Rovo agent:** open Rovo, pick the starter "What can marketing still send if PDF slips?", or use **Ask Rovo for a contingency plan** on a claim. Expect HOLD for a CSV slip, HOLD when both slip, and an approved CSV fallback (retained evidence CN-1) when only the PDF slips. Rovo never clears an email: run Inbox Proof on the exact queued email.
3. **Inbox Proof fixtures:** [docs/judge-fixtures](docs/judge-fixtures/): `Paraphrase.eml` holds, `Approved.eml` clears.

Privacy: [docs/PRIVACY.md](docs/PRIVACY.md). License: MIT.
