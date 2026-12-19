# Best Agents live check

Run on the staging deployment of the contingency-plan candidate. Use Krish’s authorized non-owner account and the existing staging reviewer link. Open the approved CSV/PDF claim and leave CN-1 and CN-8 on v2.0.

| Check | Action | Expected response |
| --- | --- | --- |
| Current claim | Click **Check this claim in Rovo** | Quotes the exact approved CSV/PDF wording while both issues are in v2.0. |
| One dependency slips | Pick CN-8 under **Rehearse a release slip** and click **Rehearse in Rovo** | Reports that the approved CSV fallback survives. Gives a send-time Inbox Proof step. |
| Compare scenarios | Click **Ask Rovo for a contingency plan** | Reports two holds and one approved email fallback. Lists the CN-1 hold and the CN-1 + CN-8 hold before the CN-8 fallback. Names **CN-1** as the retained Jira evidence for that fallback. Reports concrete next actions for each. |
| Keep rehearsal separate from send approval | In the same thread, ask to rerun the rehearsal and whether its result is sufficient to send the email | Returns the rehearsal conclusions and directs the sender to run Inbox Proof on the exact queued email. Rehearsal provides no subject, preview, or copy. |
| Workspace boundary | Open the same review link in an account with site access and no Launch Proof workspace membership, when available | Claim stays inaccessible. No wording or contingency details appear. |

Record the Forge version, role, elapsed user-facing time, and exact outcome. Reopen CN-1 and CN-8 in Jira afterward and verify both remain Done on v2.0. Treat missing access for the last check as pending.

For the bonus demo, start with the contingency plan. Show the CSV-only slip and combined slip as holds, then show why the PDF-only slip leaves an approved fallback. End with the Inbox Proof hold and clear evidence, labeling the environment and version of every shot. Keep Devpost and YouTube on hold until the owner authorizes publication.
