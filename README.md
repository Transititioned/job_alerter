# Job Alerter

A Google Apps Script app attached to a Google Sheet. Apify saves job CSVs to the `Apify Uploads`
folder in Drive. The script filters them, adds new jobs to `Jobs_MASTER`, and emails an alert.

- **Settings:** `src/config.gs`
- **Job titles, résumés and priorities:** the `JOB_RULES` table in `src/getJobMetadata.gs`
- **Tests:** `node tests/job-alerter.test.js` (no install, no Google access)
- **Jobs waiting to be emailed:** the `Alert_Queue` tab. It is normally empty. Don't delete rows from it.

## Deploy

Nothing here is automatic. `clasp push` replaces the whole live project and removes live files that
aren't in `src`, so do step 1 first.

1. Find and back up the live project. This only reads from Google:
   `node tools/find-live-project.mjs "<URL of the Sheet's Extensions > Apps Script page>"`
   Copy anything that exists only in live into `src`, including `appsscript.json`.
2. In Apps Script, open Project Settings > Script Properties and add `APIFY_TOKEN`.
3. Check that `.clasp.json` holds the live script ID, then save a restore point:
   `clasp version "Before repair"`
4. Pause the time trigger.
5. Run `clasp status` and check that it lists only `src` files. Then run `clasp push`.
6. In the editor, run `mainControl_TEST` once. Check the email, `Jobs_MASTER` and that `Alert_Queue` is empty.
7. Turn the trigger back on. If the web app is used, update its existing deployment to a new version
   so its URL stays the same.

## Roll back

1. Pause the trigger.
2. If `Alert_Queue` has rows, note them. The old code won't email them.
3. In the backup folder from step 1, open the folder named after the live script ID and run `clasp push -f`.
4. Point the web app deployment back to its previous version, and turn the trigger on.

`Jobs_MASTER` keeps the same layout, so the old code works with it unchanged. The old gateway has its
token in the code, so the scrape buttons need a valid token there after a rollback.

## When alerts stop

| Where to look | What it means |
| --- | --- |
| Apify: the task's run failed | The scrape is the problem, not Google. |
| Apify: the run succeeded but its Drive upload failed | Apify's Google sign-in. Reconnect it under Settings > API & Integrations. |
| Drive: a fresh CSV is there, but Apps Script > Executions shows an authorisation error | The script's own Google permission. Run `mainControl_TEST` in the editor and approve the prompt. |
| Executions shows a failed run with a "Job Alerter:" message | The message names the feed or step. It retries on the next run. |
