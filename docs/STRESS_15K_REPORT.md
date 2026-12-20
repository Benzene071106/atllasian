# Launch Proof offline stress report

Base commit `a9bc199ce8e6bc1f04ab61fa1cbe0b659c76d45e` on `agent-proof-tour`. Production's promotion branch had not been merged into `main`.

## Results

Seed **20261220**, Node **26.13.0**, **15,000 cases in 12.42 seconds** including the LaunchTour smoke test. A second run with seed **42** repeated the same six case classes in **11.33 seconds** without the render smoke test. Both exited with code 1 because the stress oracle found false Clears.

| Group | Cases | Seed 20261220 time | Coverage |
| --- | ---: | ---: | --- |
| Inbox Proof | 6,000 | 3.55 s | 600 Clear (450 expected, 150 false Clears), 4,634 Hold, 766 rejected during parsing |
| Claim lifecycle | 3,000 | 2.38 s | 63,576 commands, including 3,000 approval races. No authorization, version, or persistence mismatches observed |
| Jira evidence and release slips | 3,000 | 4.93 s | 2,154 single-slip calls and 8,619 paired contingency scenarios. Successful full contingency responses produced 10,792 Hold, 2,254 copy-only, and 2,036 exact-email fallback results |
| Rovo action | 2,000 | 0.01 s | Invalid inputs returned Hold after an approved-copy positive control |
| Storage and events | 1,000 | 0.37 s | 500 duplicates, 250 storms, 249 storage failure/CAS retries, and one 1,200-claim pagination exercise with two control claims |
| **Total** | **15,000** | **12.42 s** | Runtime includes the render smoke test |

`npm test` passed **154/154**, and the production-target frontend bundle built successfully on the local machine. The jsdom smoke test used the real LaunchTour and its MIME parser. The initial hidden-preview case, the original PDF email, both exports delayed, and missing PDF evidence all rendered **Hold**. The corrected CSV email rendered **Clear**. Closing and reopening via the tour trigger was available, and no uncaught render errors were observed.

## Findings

Counts below are for the primary seed. Five whitespace case classes share the same exact-comparison behavior, so they are grouped in one row. The comment result is **CRITICAL** under the requested source-content rule. The reproducer uses an inert HTML comment. The run found no case where customer-visible PDF wording or a supported hidden PDF preview cleared.

| Severity | Failing case classes | Minimal reproduction | Expected | Actual | Suspected source |
| --- | --- | --- | --- | --- | --- |
| CRITICAL | Stale PDF wording in ordinary HTML comments (150) | Use the reviewer-approved `Approved.eml` fallback after a simulated PDF slip. Add `<!-- PDF exports are available at launch. -->` to its HTML alternative and leave the approved subject, body, preview, and labels intact. | `ready: false` because the supplied rule includes HTML comments. | `ready: true`. Parsed fields exactly match the approved fixture because ordinary comment text never enters a field. Conditional-comment, hidden attribute, display, visibility, zero-size, subject, and alt-text variants held. | [parse-message.mjs:13–27](../static/frontend/inbox/parse-message.mjs#L13-L27) |
| LOW | Extra HTML space, an extra block wrapper, extra plain-text space, extra preview space, extra subject space (150 each, 750 total) | In five separate copies of `Approved.eml`, double an inter-word space in the HTML body, wrap its `<p>` in `<div>`, or double an inter-word space in the plain body, hidden preview, or subject. Keep all wording. | Strict Hold under the exact-field rule. These edits preserve the intended wording and are logged as re-export friction. | Held with “Review the fields that differ from the approved fallback or contain removed wording.” | [check-approved-email.mjs:20–28](../src/check-approved-email.mjs#L20-L28), [check-inbox.mjs:11–56](../src/check-inbox.mjs#L11-L56), [parse-message.mjs:24–29](../static/frontend/inbox/parse-message.mjs#L24-L29) |

## Proposed fixes

- Check ordinary HTML comment text for removed wording before discarding it, and keep that text separate from customer-visible wording and the hidden preview. Continue holding conditional HTML for manual review.
- Preserve exact comparisons. Use a whitespace-only difference label to explain the Hold and tell the sender which field needs an approved re-export or another review.

## Reproduce

Run from the repository root in PowerShell. The stress run uses in-memory Jira and storage adapters, blocks `fetch`, and makes no Atlassian or Forge calls. Install dependencies before the offline run.

```powershell
npm ci
npm ci --prefix static/frontend/inbox
npm test
npm run build
$env:SEED = '20261220'
node scripts/stress-15k.mjs
```

To include the LaunchTour smoke test, install the pinned DOM dependency in a separate directory during setup. Then run the same workload with `--tour`.

```powershell
npm install --no-audit --no-fund --no-package-lock --prefix ../launch-proof-stress-dom jsdom@26.1.0
$env:JSDOM_MODULE = (Resolve-Path ../launch-proof-stress-dom/node_modules/jsdom).Path
node scripts/stress-15k.mjs --tour
```

The oracle models approved MIME fields from the fixture, lifecycle state from command history, projected scenarios from issue dependencies, Rovo rejection from input contracts, and invalidation from the changed issue and committed audit transitions. The Jira adapter tests a hung response against a short real deadline and represents the corresponding upstream failure in the service as a simulated gateway timeout. The malformed-input and race cases use fake state, and the render check runs in jsdom.
