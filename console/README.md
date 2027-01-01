# Job Alerter Console

Local-only viewer/trigger for the Apify searches, running directly on your laptop. It talks
straight to Apify's API - no Google Drive, no Google credential, nothing it touches affects the
live Apps Script pipeline or Apify's own schedules. Closing the window pauses nothing.

## First run

Double-click `run_console.bat`. It will:
1. Create `config.local.json` from `config.example.json` and open it in Notepad - set a real
   Apify API token for each feed (`AI`, `PM`, `GRC`), save, close Notepad, and run
   `run_console.bat` again. **Each feed has its own token** because they can live under
   different Apify accounts - an API token only ever sees its own account's tasks. If two feeds
   genuinely share one account, just put the same token in both.
2. Create a local virtual environment and install `gradio` and `apify-client` into it.
3. Launch the console and open it in your browser.

`config.local.json` is gitignored - it's never committed, and no token ever appears in source.

## If something doesn't work

1. Press **Check connections** on the first tab. It names the cause for each feed and what to do. It only reads, so it never starts a run.
2. If you change a token in `config.local.json`, press **Reload config**. You don't need to restart.
3. Open **Log** at the bottom of the page, or `console/logs/console.log`. It lists every Apify request, its result and how long it took. Tokens are blanked out, so it's safe to share.

| Apify says | Meaning |
|---|---|
| `401 user-or-token-not-found` | The token is mistyped, expired or deleted |
| `403 insufficient-permissions` | Apify knows the token, but it isn't allowed to use that task. It has limited permissions, or it's from another account |
| `404 record-not-found` | The task was deleted, or belongs to another account |

A feed with no token is left out, and the others still work.

## What it does

- **Run & status tab:** run all feeds or one at a time, see each feed's last run status, item
  count and any error, straight from Apify.
- **Schedules tab:** view and edit each feed's existing Apify schedule (enable/disable, change
  the cron expression). This edits Apify's own scheduler - the console has no scheduler of its own.
- **Coming later tab:** placeholder for career-website monitoring and GPT supplementary search,
  built against the same interface as `apify_source.py` (see `sources/`).

## What it deliberately doesn't do

- It doesn't read or write the Google Sheet. "Item counts" here are what Apify scraped, not the
  post-dedup count that lands in `Jobs_MASTER` - that's still the email alert's job.
- It doesn't touch the Apps Script trigger.
- It doesn't replace the Apps Script pipeline's own CSV ingestion from Drive - that's a separate
  decision (see the main repo README) if you want to rewire the pipeline to pull from Apify
  directly too.
