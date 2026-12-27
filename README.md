# Job Alerter

Two separate, standalone Google Apps Script projects (neither is bound to the Sheet) feed one
shared Google Sheet, `Seek_Job_Alerter_(data & AI)_WORKBOOK`
(`1B6ZM-jSdDoRPDN0PCZtBBUzMK0x6gAlnBLHSejmSbt4`):

- **`src/`** - the pipeline. A time trigger runs it on a schedule. Apify saves job CSVs to the
  `Apify Uploads` Drive folder; this project imports them, filters and dedupes, scores a résumé
  match, and emails an alert. Live project: `18kw5wf0rGjPDtG-OXs4npx6oNttiQdr1nhwU2gACMRuslCs-ftrhLOCb`.
- **`gateway/`** - a tiny web app with one job: a button on a website hits its deployment URL to
  start an Apify scrape on demand. Live project: `1SgPS0K0IkfOIQ8j6U-le1Lg1jfTjRp36f2EuwRBOBGGKLSU96WRKA5I-`.

They're separate because that's how they're actually deployed today (separate trigger, separate
web app deployment/URL, separate failure modes). Don't merge them without a reason to.

- **Settings:** `src/config.gs`
- **Job titles, résumés and priorities:** the `JOB_RULES` table in `src/getJobMetadata.gs`
- **Tests:** `node tests/job-alerter.test.js` (no install, no Google access - mocks live in
  `tests/mock-gas.js` and load both `src/` and `gateway/` into one sandbox, same as real Apps
  Script sharing one global scope across a project's files)
- **Find/verify the live project(s) and back them up, read-only:**
  `node tools/find-live-project.mjs ["<Sheet's Extensions > Apps Script URL>"]` - this is how the
  two script IDs above were confirmed. Re-run it after any live-side change to catch drift.
- **Jobs waiting to be emailed:** the `Alert_Queue` tab. It is normally empty. Don't delete rows from it.

## The recurring failure, root-caused

Both live projects are **standalone** scripts, not bound to the Sheet. For a standalone script,
`SpreadsheetApp.getActiveSpreadsheet()` returns `null` on every time-trigger run (and usually on a
manual run from the editor too - there's no "active" spreadsheet without a bound UI). The live
`src` project had accumulated debug functions (`debugSpreadsheetConnection`, `rescueAndBind`) built
to chase exactly this symptom, and a previous `activateSpreadsheet()` worked around it by searching
Drive by filename and *creating a brand-new blank spreadsheet* if the search came up empty or
ambiguous - which is its own silent-data-loss hazard if Drive ever has more than one file with that
name.

Fix: `getSpreadsheet_()` in `src/getSpreadsheet.gs` opens the workbook by its fixed ID
(`CONFIG.SPREADSHEET_ID`) instead. Override with the script property `MASTER_SPREADSHEET_ID` if you
ever need to point a copy of this script at a different workbook. Every function that used to call
`SpreadsheetApp.getActiveSpreadsheet()` now calls `getSpreadsheet_()`.

This is independent of Apify's own Google sign-in, which can *also* fail (see the troubleshooting
table below) - the two were easy to conflate because both present as "alerts stopped coming."

## Security: rotate the Apify token

The live `gateway` project (read-only backup taken before any change: see below) has Apify API
tokens hardcoded in plaintext in `debugListMyTasks.js`, `triggerPMScrape.js`, `triggerPMScrape_v2.js`,
`triggerPMScrape_v3.js` and `verifyWhoAmI.js`. Treat both tokens found there as compromised and
**rotate them in the Apify console**. `gateway/Apify_Integration_Gateway.gs` only ever reads the
token from the `APIFY_TOKEN` script property - set the new token there, never in code.

## Backup taken before this repair

A read-only `clasp pull` of both live projects, taken 2026-12-27, is at
`C:\Projects\job_alerter_LIVE_BACKUP_2026-12-27\` (deliberately outside this repo, since the gateway
backup contains the plaintext tokens above - never commit that folder).

## Deploy

Nothing here is automatic, and `clasp push` replaces the whole live project with whatever is in
that folder. Each of `src/` and `gateway/` has its own `.clasp.json` with the real live script ID,
so always run `clasp` from inside the one you mean to push.

1. In each project's Apps Script editor, open Project Settings > Script Properties and set:
   - `src`: nothing is required (`CONFIG.SPREADSHEET_ID` has the live ID baked in). Set
     `MASTER_SPREADSHEET_ID` only if you want to override it.
   - `gateway`: `APIFY_TOKEN` (see security note above).
2. Save a restore point in each: `cd src && clasp version "Before repair"`, then the same in `gateway`.
3. Pause the `src` project's time trigger.
4. `cd src && clasp status` - check it lists only the files you expect - then `clasp push`.
   Repeat from `gateway` for that project.
5. In the `src` editor, run `mainControl_TEST` once. Check the email, `Jobs_MASTER`, and that
   `Alert_Queue` is empty afterwards.
6. Turn the `src` time trigger back on. If `gateway`'s web app is used, deploy it as a new version
   of the *existing* deployment so its URL doesn't change.

## Roll back

1. Pause the `src` trigger.
2. If `Alert_Queue` has rows, note them - the previous code may not email them the same way.
3. From `C:\Projects\job_alerter_LIVE_BACKUP_2026-12-27\proj3_pipeline_18kw5wf0r`, run
   `clasp push -f` (that folder's `.clasp.json` already points at the live `src` script ID).
   Do the same from `proj2_gateway_1SgPS0K0` for the gateway if needed.
4. Point the web app deployment back to its previous version, and turn the trigger back on.

## When alerts stop

| Where to look | What it means |
| --- | --- |
| Apify: the task's run failed | The scrape is the problem, not Google. |
| Apify: the run succeeded but its Drive upload failed | Apify's Google sign-in. Reconnect it under Settings > API & Integrations. |
| Drive: a fresh CSV is there, but Apps Script > Executions shows an error on the first line of a function | Almost certainly the spreadsheet-binding bug above - check `getSpreadsheet_()` is actually being used, and that `CONFIG.SPREADSHEET_ID` / `MASTER_SPREADSHEET_ID` is still correct. |
| Executions shows a failed run with a "Job Alerter:" message | The message names the feed or step. It retries on the next run. |

## Known inert files

`src/processFreshness.gs` (operates on `PM`/`BA` tabs that don't exist in the current layout) and
`src/trapApifyPM_scrape_call_DEBUG.gs` (empty) aren't called from anywhere in the pipeline. Left in
place rather than deleted - harmless, but safe to remove in a future cleanup.
