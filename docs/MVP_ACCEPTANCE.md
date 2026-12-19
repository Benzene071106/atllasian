# Launch Proof MVP completion gates

Scope: product architecture, source integration and CI, deployment, verification, Jira, approval, persistence, permissions, demo fixtures, UI and automatic invalidation. Rovo and submission assets are intentionally deferred.

## Build checks
- Core regression tests on Node 22, SDK export validation and production frontend build. Local Forge CLI authentication and manifest lint are separate.
- Deploy to the existing development app using its registered app ID. Do not register again. Upgrade installations as requested by Forge.
- Confluence is required, Jira is optional but necessary for evidence and events. Same-site compatibility shares the installation ID; verify storage visibility across modules on this site.

## Live acceptance
1. Open Launch Proof in Confluence. Confirm CN-1 and CN-2 return numeric issue and Done status IDs with release 10100. CN-4 must remain in progress. A nonexistent issue must fail closed.
2. Create a page-bound workspace using page 3407874, release 10100, and a distinct authorized reviewer. Verify reopen and persistence after refresh. Test another account outside membership and a member without page/issue access.
3. Register combined CSV/PDF, CSV-only, role permissions and scheduled reports claims. Verify first three pass, fourth fails. Submit/approve first three with separate users. Attempt self-approval and stale concurrent actions.
4. Move only CN-2 to 10101. Do NOT manually refresh or recheck before checking Forge logs for event handling; inspect stored approval state afterward. Verify only combined claim moves to NEEDS_REVIEW and audit shows automatic monitor. Restore release after test; no automatic reapproval.
5. Edit CN-1 description; verify no approval changes. Exercise deletion or app evidence unavailability using a disposable task, not existing unrelated data. Test reconciliation after an event is missed.
6. Revise combined wording and requirements to CSV only, submit and approve with a second account. Verify audit chronology and dashboard counts. Check narrow viewport, keyboard controls and theme readability.

## Boundaries
Event handlers perform bounded scans of stored claims, checking only claims with the changed stable issue ID; scheduled reconciliation scans all active approvals in batches and resumes from a lexicographic checkpoint, not a stored cursor. Large installations require a dependency index and queue before production scale. Missing app-level evidence invalidates conservatively; user-specific access failure denies viewing and mutation without invalidating shared state. Event timing and scheduled processing are not guaranteed instantaneous. A claim read can persist known failure, so inspect logs before opening claim when proving automatic processing. The monitor does not write to Jira. A storage failure may delay invalidation; live user read still checks current evidence. Aggregate history remains bounded and rejects oversize writes. Workspace membership currently fixed at creation. Dashboard counts cover loaded claims only. Live cloud storage semantics, cross-product permissions, trigger execution, reviewer workflow and browser rendering are not established by mocks.

Demo fixtures: CN-1 (66400), CN-2 (66401), CN-3 (66402), CN-4 (66403), CN-5 (66404); target release 10100 and postponed release 10101. Use only these fictional records.
