# Launch Proof privacy notice

Last updated 14 December 2026.

Launch Proof is a Forge app that runs inside Atlassian Cloud. It helps an authorized user check whether engineering evidence in Jira supports wording linked to a Confluence page.

## What the app reads and stores

- Launch Proof reads Jira issue keys, status and fix-version assignments and checks access to the linked Confluence page. The app uses the signed-in account for interactive reads. Its scheduled and Jira-event checks use the installed app's access.
- The app stores workspace and claim records, claim wording and revisions, linked page and Jira IDs, expected and observed evidence, and approval and audit records. These records can contain the Atlassian account IDs of workspace members and the people who authored or reviewed a claim.
- Records live in Forge-hosted storage associated with the installation. Workspace membership and access to underlying Atlassian content determine what a user may see. The app does not send claim or evidence content to an external service. Its automatic-monitor logs record counts and outcomes.

## Support and data requests

For support or a data request, contact the maintainers through [Launch Proof Issues](https://github.com/Benzene071106/atllasian/issues). Describe the request without posting personal data, claim wording, or evidence in the public issue. The maintainers can coordinate a private follow-up if needed.

Atlassian describes post-uninstall handling in the [Forge-hosted storage lifecycle documentation](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).