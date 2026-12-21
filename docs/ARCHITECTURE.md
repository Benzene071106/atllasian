# Architecture

Launch Proof is a single Forge app (`nodejs22.x` runtime) with a Custom UI frontend, a Rovo agent and two background triggers.

## Modules (`manifest.yml`)

| Module | Purpose |
| --- | --- |
| `confluence:globalPage` **Launch Proof** | Workspaces, claims, approval workflow, sample tour |
| `confluence:contentAction` **Launch Send Check** | Inbox Proof on the current page's claims |
| `jira:issuePanel` **Launch Proof** | Same workspace data from inside a Jira issue |
| `rovo:agent` + `action` **check-launch-copy** | Read-only answers: approved wording, holds, slip rehearsals, contingency plans |
| `trigger` on issue update/delete | Re-verifies only claims that reference the changed issue |
| `scheduledTrigger` every 5 minutes | Reconciles all active approvals in batches, in case an event was missed |

## Backend (`src/`)

- `index.js` wires the resolver, Rovo action and trigger handlers. Every resolver call requires a signed-in account.
- `workspace-service.mjs` binds a workspace to a Confluence page and a member list. Access needs membership **and** a successful as-user page read.
- `claim-service.mjs`, `workflow.mjs` and `verification.mjs` hold the claim lifecycle: `DRAFT → PENDING_REVIEW → APPROVED`, with `NEEDS_REVIEW`, `REJECTED` and `ARCHIVED`. Authors cannot approve their own claims. Writes use a conditional transaction on `revisionVersion`, so concurrent edits cannot silently overwrite each other.
- `jira.mjs` reads issue status and fix versions with a bounded deadline. Interactive reads use the signed-in user; triggers use the app.
- `monitor.mjs` invalidates approvals when evidence breaks. It never writes to Jira and never re-approves.
- `release-slip-rehearsal.mjs`, `release-slip-pairs.mjs` and `rovo-contingency-plan.mjs` simulate one or two issues leaving the release, in memory only.
- `rovo-launch-copy.mjs` and `send-copy-batch.mjs` back the Rovo action. Returned wording is quoted, never generated.
- `rovo-claim-tools.mjs` backs the read-only actions find-claims-at-risk, explain-hold, draft-review-request, can-i-promise (also used by the `launch-claim-checker` Rovo skill in `skills/`) and the Confluence release-notes check. It uses a read-only storage view, so it never writes. Evidence reads stop at 12 s and the whole action by 20 s, inside Forge's 25 s limit.
- `rovo-sample.mjs` builds an in-memory SAMPLE workspace for sites with no workspace, so Rovo answers are clearly labelled sample data. It never touches tenant storage or Jira.
- `issue-dependents.mjs` counts approved claims that depend on a Jira issue for the issue panel.
- `launch-send-check.mjs`, `check-inbox.mjs` and `check-approved-email.mjs` are the Inbox Proof comparison engine, shared with the browser.
- `forge-repository.mjs` stores claims in a Forge custom entity (`lp-claim`) with indexes by workspace and by up to five linked issues. Claim history is capped at 120 KB and rejects oversize writes instead of truncating.
- `cloud-validation.mjs` is a diagnostic that only runs in the DEVELOPMENT environment for one configured account. It always denies in staging and production.

## Frontend (`static/frontend/`)

React 18 Custom UI built with Vite into `static/frontend/dist`, the only Forge resource. `scripts/inbox-build.mjs` swaps the Launch Send Check entry for `inbox/InboxAction.jsx`, and `scripts/launch-tour-build.mjs` adds the sample tour to the global page with sample claims resolved at build time. Inbox Proof parses `.eml` files in the browser (`postal-mime`, `parse5`), up to 1 MB. It never renders email HTML, loads remote images or sends anything.

## Security boundaries

- Scopes are read-only for Jira and Confluence plus app storage. No API tokens are stored.
- Missing, deleted or unreadable evidence fails closed: the claim holds.
- A user who lacks access to the page or issues is denied, without changing shared state.
- Rovo output is treated as advice. Only Inbox Proof on the exact queued email can clear a send.

## Known limits

Workspace membership is fixed at creation. Event and scheduled processing are not instantaneous. Dashboard counts cover loaded claims only. A claim links at most five Jira issues.
