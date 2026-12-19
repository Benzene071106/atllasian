# Live validation runbook

Use the registered app ID from your existing local manifest; never register again. Keep the current working checkout intact. Latest candidate includes patched transitive dependencies, index migration, and a development-only diagnostic.

## Development deployment
- Run npm install, npm test, npm run test:forge-runtime, npm run build, forge lint, and npm audit --audit-level=low. Record the commit SHA and keep the generated lockfile for reproducibility. Do not disable lint or verification. The runtime smoke check starts the actual backend with real SDKs in native ESM and a production webpack bundle without making cloud API calls.
- Set LP_VALIDATION_ACCOUNT in the development environment to your own actual Atlassian account ID. The diagnostic requires both the trusted runtime DEVELOPMENT environment and matching resolver account ID. Never enable it in production.
- Deploy to development. Approve only the specific expected manifest approval if Forge prompts. Run forge storage entities indexes list -e development and require ACTIVE for every index before testing. Check forge install list -e development; upgrade the Confluence installation and ensure Jira is connected.
- Open Launch Proof, click Run cloud checks once, capture the JSON report and forge logs -e development --since 10m. Repeat in small batches only if the previous run cleaned up. This is bounded real cloud storage/concurrency testing (one record, four competing writes, four parallel reads, indexed queries), not a sustained load benchmark.
- Diagnostic keys are synthetic and randomly generated, normal monitoring skips the reserved diag- workspace prefix, and the diagnostic never changes Jira or Confluence. A failed or interrupted cleanup can leave a lock/record. Inspect the exact run ID in development storage and remove only those diagnostic keys after verifying no active run. Do not delete ordinary claims or reset storage.

## Actual multi-user and cross-product test

### Observed runtime blocker: 10 December 2026

The live Confluence installation was still on version 2.2.0 and the Forge console marked it as outdated. Reading CN-1 through this installation failed before any Jira request: the resolver log reported `TypeError: out_namespaceObject is not a constructor`. The site data was independently readable through the Jira connector. Development showed version 3.1.0; staging and production had not been deployed.

The source fix normalizes the CommonJS `@forge/resolver` default export before constructing the resolver. The runtime smoke check fails against the original import and passes against the corrected full backend, including authentication guards. This local evidence does not confirm a successful cloud rollout. Check index readiness, deploy the corrected source, and upgrade the existing installation before repeating browser tests. Preserve the registered app ID and existing data. The later deployment failure's cause remains unconfirmed; its reindexing warning alone is not a diagnosis.

### Test procedure

1. Use real existing demo page 3407874 and target release 10100. Read CN-1/CN-2 in the actual app. Check returned status IDs, and ensure CN-4 is not done.
2. Create workspace with the real second reviewer account ID, which must have page and Jira access. Register combined and CSV-only claims, submit as author. Author cannot approve. Reviewer opens the same workspace ID in a distinct signed-in browser profile and approves both. A third nonmember (if available) must be denied; remove access only on disposable test resources, never unrelated work.
3. Reload the browser; verify persistence. Check the Jira issue panel and the Confluence global page share the same workspace data.
4. Move CN-2 only to v2.1 after initial approval. Inspect automatic event logs before refreshing the UI so manual read invalidation does not mask a missing event. Check the combined claim is NEEDS_REVIEW with system actor, CSV-only is APPROVED. Restore CN-2 to v2.0; verify no automatic reapproval. Revise combined claim to CSV only and have reviewer approve. Preserve evidence and screenshots.
5. Measure small bursts of actual runtime calls and report request counts, latency, failures, rate-limit responses, and cleanup. Stop on errors or rate limiting. Larger sustained cloud load requires an approved dedicated site and agreed quotas; don't flood this site.

## Staging and production gates
- Disable diagnostic setting in development after completing tests; redeploy if needed. Staging and production diagnostic guard must always deny.
- Deploy the same verified source to staging. Install on an isolated test site; validate permissions, UI, storage and monitoring. Storage is environment-isolated; don't expect development records to appear.
- Promote to production only after development and staging pass, with explicit release evidence and recovery plan. Verify production deployment metadata and clean install on an approved site, not customer data. No production load test. Don't uninstall an existing app to fix a deployment or delete indexes already deployed to staging/production.
- Release remains blocked until the cloud checks are observed. Mock tests and Jira connector reads do not establish actual Forge runtime behavior.
