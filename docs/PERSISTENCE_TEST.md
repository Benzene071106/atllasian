# Persistent workspace acceptance checks

This branch adds a first manually operated persistent claim workspace. The Forge Custom Entity Store uses a conditional transaction on revisionVersion so two concurrent writes cannot silently overwrite each other. The workspace is bound to a Confluence page; each access requires explicit membership and a successful asUser page read. Jira evidence is read as the current user. No API tokens are stored.

## Deployment

Preserve the registered app ID from the local manifest. Never register the existing app again. Build, run tests and Forge lint before deploying to development. Upgrade the required Confluence installation for the added storage:app and read:page:confluence scopes, then verify the connected Jira product.

## Live test

1. Use the evidence reader to check CN-1 and CN-2, copy their numeric issue and Done status IDs. Confirm both have release ID 10100.
2. Create a workspace named Analytics Platform v2.0 with Confluence page ID 3407874 and target release ID 10100. Enter a distinct real reviewer account ID if available. Save the generated workspace ID.
3. Register the combined CSV and PDF claim and the CSV-only claim with the actual IDs and same Done status requirement. Open each and confirm live evidence PASS.
4. Reload and reopen the workspace using its ID. Confirm the claims persist. The index is eventually consistent; a known claim ID can be read directly.
5. Submit and approve using separate authorized accounts. Verify self-approval and nonmember access fail.
6. Change CN-2 to release 10101 only after initial approvals. Reopen or manually recheck the combined claim; only that claim should require review. Restore CN-2 after the scenario. Evidence recovery must not restore an invalidated approval.
7. Revise the combined claim to CSV only and submit for reapproval.

## Limits and future work

This is not automatic event monitoring or the final dashboard. The current role list is immutable per workspace. The frontend uses one common status ID for linked issues and supports five issues per claim. Historical records are stored as a bounded claim aggregate, with a 120 KB safety ceiling; exceeding it rejects the update rather than truncating history. A separate append-only history store and event dependency index are planned before production. Unavailable user evidence blocks viewing claim detail; an app-level background recheck and improved redacted status UX are pending. Cross-product storage access, cloud conditional transactions, actual permission checks, and fresh installation must be exercised live. CI tests use simulated storage and Jira responses.
