# Testing

## Automated checks (also run in GitHub Actions)

| Command | What it covers |
| --- | --- |
| `npm test` | 163 Node tests: verification, workflow, storage, monitor, Rovo action, Inbox Proof, adversarial and stress cases |
| `npm run test:forge-runtime` | Starts the real backend with the Forge SDKs in native ESM and in a production webpack bundle, checking entry initialization and authentication guards without cloud calls |
| `npm run build` | Production Custom UI bundle |
| `node e2e/browser-check.mjs` | Playwright run of the UI against a mocked Forge bridge |
| `node scripts/reliability-loop.mjs` | Repeats the suite with varied seeds to catch flaky behavior |
| `node scripts/dependency-compatibility.mjs` | Checks that overridden transitive dependencies still behave correctly |
| `npm audit` | Dependency security audit |

Tests use simulated storage and Jira responses. They do not prove live Forge behavior, so the live checks below are also needed before a release.

## Offline demos

```sh
node scripts/inbox-rehearsal.mjs inbox-demo.html     # standalone Inbox Proof page
node e2e/inbox-proof.mjs inbox-demo.html             # browser check of that page
node scripts/build-release-rehearsal.mjs rehearsal.html
node scripts/build-copy-recall.mjs recall.html
```

Each script refuses to overwrite an existing file. See [static/frontend/inbox/README.md](../static/frontend/inbox/README.md) for the Inbox Proof walkthrough.

## Live acceptance (staging site)

Use fictional records only: CN-1 (CSV export) and CN-8 (PDF export) in target release v2.0.

1. Create a workspace bound to a Confluence page with a second reviewer account. Register the combined CSV/PDF claim and a CSV-only fallback. Submit as the author and approve as the reviewer. Self-approval and non-member access must fail.
2. In Rovo, check the claim, rehearse a CN-8 slip and ask for a contingency plan. Expect two holds (CN-1, CN-1 + CN-8) and one approved CSV fallback with CN-1 as retained evidence. Jira must be unchanged.
3. Move CN-8 out of v2.0. Check the Forge logs before refreshing the UI: the event trigger must move the combined claim to `NEEDS_REVIEW`. Restore CN-8 and confirm there is no automatic re-approval.
4. Run Inbox Proof on `docs/judge-fixtures/Paraphrase.eml` (Hold) and `Approved.eml` (Clear).
5. Restore the original Jira state even if a step fails.

Deploy the same verified commit to staging before production. Never re-register the app, uninstall it to fix a deployment, or delete indexes in staging or production.
