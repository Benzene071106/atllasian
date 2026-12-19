# Inbox Proof for Launch Send Check

An email can promise PDF export on a lock screen even when its body correctly says CSV only. Check a test email in Confluence before handing the campaign over to the sender.

## Run the offline demo

From the repository root with Node 22, the existing app dependencies and Playwright browsers installed, run the following commands. Use a new output filename for each build.

```sh
npm ci --prefix static/frontend/inbox --ignore-scripts
node scripts/inbox-rehearsal.mjs inbox-demo.html
node e2e/inbox-proof.mjs inbox-demo.html
node --test
```

1. Open the HTML file. Keep **Both exports ready** selected. Click **Record approved draft**, then **Check test email**. The body matches the recorded wording.
2. Select **PDF slips · Corrected body, stale preview**. Click **Check test email**. The HTML and plain text both match. The preview still says “Your PDF is ready”. Expect **Hold** and SAMPLE-2.
3. Select **PDF slips · Corrected everywhere**. Check again. Expect **Test email checked** and no flagged fields. Keep the original recording for the entire test.

The rehearsal uses sample claims and real MIME files generated locally. It has no live Jira connection.

## Prepare a Forge candidate

This action uses its own build entry so that existing release packages remain intact. Supply the previous hardened Launch Send Check package and a new destination directory.

```sh
node scripts/prepare-inbox-proof.mjs ../atlasiann/launch-proof-send-hardening-candidate ../atlasiann/launch-proof-inbox-candidate-next
```

The package preserves the server code and permissions. Install the package dependencies before deployment. Run Forge lint inside that directory. Building alone leaves deployed environments unchanged.

## Live staging test

Use a disposable Jira issue for PDF and a separate CSV issue. Start with both in the target release, a reviewer-approved primary claim and its approved CSV fallback. Record the initial issue state for cleanup.

1. Open **Launch Send Check** on the linked Confluence page. Enter the staging workspace ID, record the full original body and keep that window open. Put the approved claim on a line of its own.
2. Choose **Test email (.eml)**. Check the original test email. Move only the PDF issue out of the release. Check the same file again. Expect **Hold** with the changed issue key and approved fallback.
3. Try a test email with both bodies corrected and a stale PDF preview. Expect only the preview to be flagged. Correct the preview and recheck. Expect the file to clear. Recheck the pasted-text path too.
4. Restore the original issue state even if any step fails. Check the claim state and follow the normal review process if reapproval is required.

## Scope and privacy

The browser reads one .eml file up to 1 MB. Only the workspace ID and pagination cursor go to the copy service. The app never renders email HTML, loads remote images or sends email. A hold is advice to the operator. It cannot pause an external campaign.

Plain text must match the full checked draft after line-ending normalization. HTML body comparison collapses layout whitespace. Keep footers and personalization consistent. The subject, recognized hidden text and labels are scanned for words removed by the approved fallback. Review paraphrases, image content and client-specific layouts manually. A draft first recorded after fallback activation lacks the original comparison and needs manual review.
