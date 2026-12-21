# Launch Proof

**Stop launch emails from promising features that slipped.**

Launch Proof is an Atlassian Forge app for Confluence, Jira and Rovo. A product marketer writes a launch claim ("Export to CSV and PDF"), links it to the Jira issues that make it true, and a second person approves the wording. If a linked Jira issue later leaves the release, the claim is pulled back for review automatically. Before the email goes out, Inbox Proof checks the exact queued `.eml` file, including its subject line and hidden preview text, against the wording that is still approved.

## Install

**[Install Launch Proof](https://developer.atlassian.com/console/install/810ccb98-876e-4551-b2cd-7e76c7135e6b?signature=AYABeMF6bmXfrfgPwcFLMywUZHEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB9BYzIuELsWr4ExzHpJ795AAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOdIiq51OgATzugcMgIBEIA7rHrL00uwvo7%2Fe5PtK1LBWQmf%2BbuJQRUuUL6ZTO5kKJC7jOue%2BbHJRkCljOgLv079OFNauuwQ2E9fLGUAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGFg6PdomkZW%2FKAA9MqLNUaAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDQaP5AfkXmpylmfnAgEQgDtEWzvqdAaoV1AP695%2F%2Flf3O%2FyhzWOQ9C3AjvJNmEphel7a7Weop%2Byk%2FLxTlsAZ0tYQ%2BcRjTcaAm116DgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZvPsMzdmzZBzfxef6rKYOsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxvi5JeVjUa8XAt9J4CARCAOxdhN%2BdOzZVqNP2vkEkIuBOW9j39XgAmW4jK848WD6L8cIXLg2vFEdvZ4d%2FXH%2Bz0cWnfIcaitp1OmuhWAgAAAAAMAAAQAAAAAAAAAAAAAAAAALRi1Yy7tpW79osFUESJ%2Fub%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIGqsLDlS1CYOnAVhx6%2FnLCRs88LwmAeuMIRDcVe3IwgACZMwGEXEAu0MFiX9d4isTOq6334pZGgyWHU7K34jSVnIA%3D&product=confluence&product=jira)** on an Atlassian Cloud site you administer. Confluence is required. Connect Jira on the same site for live evidence. Rovo must be enabled to use the agent.

Permissions requested: read Jira issues (`read:jira-work`), read Confluence pages (`read:page:confluence`) and app storage (`storage:app`). The app never writes to Jira or Confluence and never sends email.

## Why it is different

- **Approved wording, not generated wording.** Rovo only quotes text a second person approved. It never writes new launch copy.
- **Contingency plans before the slip.** Rehearse "what if this Jira issue misses the release?" for one issue or every pair of issues, and see which approved fallback still holds. Jira is not changed.
- **Checks the real outgoing email.** Inbox Proof reads the `.eml` file itself. A body can be corrected while the subject or preview still promises the slipped feature, and Inbox Proof catches that.
- **Fails closed.** Missing or unreadable evidence holds the claim. Approvals are never restored automatically.

## Try it in 5 minutes

1. **Sample tour, no setup.** In Confluence open **Apps → Launch Proof → Try the PDF slip**. It uses built-in sample data. Jira is not read or changed.
2. **Rovo agent.** Open Rovo, choose **Launch Proof Release Check** and pick the starter *"What can marketing still send if PDF slips?"*. On an approved claim, use **Ask Rovo for a contingency plan**. Expected: a CSV slip holds, both slipping holds, and a PDF-only slip leaves the approved CSV fallback. Rovo always says to run Inbox Proof before sending.
3. **Inbox Proof.** On a linked Confluence page choose **••• → Launch Send Check**, then check the sample emails in [`docs/judge-fixtures`](docs/judge-fixtures/): `Paraphrase.eml` is held and `Approved.eml` clears.

A fresh account outside any Launch Proof workspace sees "Workspace not accessible" on real claims. That is the membership check working. The sample tour is open to everyone.

## How it works

```
Confluence page ──► Launch Proof workspace ──► claims (wording + linked Jira issues)
                                                   │
Jira issue change ──► event trigger ──► re-verify ─┤──► NEEDS_REVIEW if evidence breaks
5-minute schedule ──► reconciliation ──────────────┘
Rovo agent ──► check-launch-copy action ──► approved wording / HOLD / fallback
Rovo agent ──► find-claims-at-risk / explain-hold / draft-review-request / check-text ──► read-only answers + evidence receipt
Rovo skill launch-claim-checker ──► can-i-promise ──► YES only for exact approved wording
Jira issue panel ──► "N approved launch claims depend on this issue"
Confluence page ••• ──► Check release notes ──► Can stay / Remove or replace
Inbox Proof (browser) ──► parse .eml ──► compare subject, preview, bodies to approved text
```

### Rovo agent, skill and checks

- **Which claims are at risk?** `find-claims-at-risk` ranks a workspace's claims from live Jira evidence: Held, Unverified, At risk (approved but no approved fallback), Needs review, Covered. It checks up to 30 claims within the time limit and says when it could not check them all.
- **Why is it held?** `explain-hold` names the Jira issue and field that changed, the before and after values and when, read from the issue changelog, plus the approved wording now on hold.
- **Ask the reviewer.** `draft-review-request` drafts a note. It never sends anything and only quotes stored approved wording.
- **Can I promise X?** The reusable Rovo skill `launch-claim-checker` (Forge Preview module) calls `can-i-promise`. It answers yes only when the exact sentence is approved and its Jira evidence matches now, or when it is the approved fallback for a primary held by a release change.
- **Check a pasted message.** `check-text` checks a sales reply, support macro or post for exact claim wording that is held or not approved.
- **Evidence receipt.** Every answer ends with "Checked N claims against M Jira issues just now", and says "Incomplete" when not every claim could be checked.
- **SAMPLE scenario.** On a site with no Launch Proof workspace, the agent answers from a built-in sample (PDF export slipped to release 2.1) and labels every answer "SAMPLE scenario, not your data". The sample lives only in memory for that request; nothing is read from or written to your site.
- **Scenario Map.** "Compare all release slips" now also shows a grid: one cell per single or paired slip, labelled Hold / Copy only / Email OK. Click or press Enter on a cell to read its plan. Jira is unchanged.
- **First-run guide.** The Launch Proof home opens with a short guide: what it is for, a one-click start of the 2-click sample, and a visible "Skip guide" button ("Show guide again" brings it back). The choice is kept in this browser only; nothing is stored in Forge and no feature is ever blocked.
- **Jira issue panel** shows how many approved launch claims depend on the issue. Moving it out of the release holds them.
- **Check release notes** (Confluence page menu) finds exact claim wording on the page and marks each sentence "Can stay" or "Remove or replace". Reworded promises are not detected.

All of these are read-only: they change nothing in Jira, Confluence or app storage. No extra permissions are needed.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for modules, storage and security boundaries.

## Development

Requires Node.js 22.

```sh
npm ci
npm ci --prefix static/frontend/inbox --ignore-scripts
npm test                    # unit, adversarial and stress tests (node:test)
npm run test:forge-runtime  # loads the real backend with the Forge SDKs, ESM and webpack
npm run build               # writes the Custom UI bundle to static/frontend/dist
forge lint                  # requires the Forge CLI and forge login
```

Testing details and the browser and reliability checks are in [docs/TESTING.md](docs/TESTING.md).

## Repository layout

| Path | Contents |
| --- | --- |
| `manifest.yml` | Forge modules, Rovo agent and action, triggers, storage and scopes |
| `src/` | Backend: resolver, Rovo action, verification engine, monitor, storage |
| `static/frontend/` | Custom UI (React). `inbox/` holds Inbox Proof and the sample tour |
| `scripts/` | Build, runtime smoke test, offline demo builders, reliability loop |
| `tests/`, `e2e/` | Node tests and Playwright browser checks |
| `docs/` | Architecture, testing, privacy and sample emails |

## Privacy and license

Data stays in Forge-hosted storage for the installation. See [docs/PRIVACY.md](docs/PRIVACY.md) and [SECURITY.md](SECURITY.md). Released under the [MIT License](LICENSE).
