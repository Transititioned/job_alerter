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
