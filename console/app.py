"""
Job Alerter console - local-only Gradio UI.

Run via run_console.bat, or directly with: python app.py
Reads results straight from Apify (see apify_source.py) - no Drive, no Google credential needed
for this view. Closing this window has no effect on the Apify schedules or the Apps Script
trigger; it's a pure viewer/trigger, nothing lives here that automation depends on.
"""
import functools
import platform
import sys
from importlib.metadata import version

import gradio as gr

import console_log
from apify_source import ApifySource, explain
from config import ConfigError, load_config
from console_log import log

console_log.setup()
log.info("Console starting: Python %s, gradio %s, apify-client %s, %s", sys.version.split()[0], version("gradio"), version("apify-client"), platform.platform())

try:
    CONFIG = load_config()
    CONFIG_ERROR = None
except ConfigError as e:
    CONFIG = None
    CONFIG_ERROR = str(e)
    log.error("Not configured: %s", e)

SOURCE: ApifySource | None = None
FEED_NAMES: list[str] = []
if CONFIG:
    SOURCE = ApifySource(feeds_config=CONFIG["feeds"])
    FEED_NAMES = SOURCE.feeds
    log.info("Feeds: %s", ", ".join(f"{f} (task {SOURCE.task_ids.get(f, 'to be discovered')})" for f in FEED_NAMES))

STATUS_COLUMNS = ["Feed", "Task", "Status", "Started", "Finished", "Items", "Error", "Run URL"]


CHECK_COLUMNS = ["Feed", "Result", "Apify account", "What's happening", "What to do"]


def logged(fn):
    """Nothing fails silently: an unexpected error goes to the log in full and to the screen in one line."""
    @functools.wraps(fn)
    def run(*args):
        try:
            return fn(*args)
        except Exception as e:
            log.exception("%s failed", fn.__name__)
            raise gr.Error(f"{explain(e)} See the log at the bottom of the page.") from e
    return run


def _status_rows() -> list[list]:
    rows = []
    for s in SOURCE.get_all_statuses():
        rows.append([s.feed, s.task_name or s.task_id or "(not found)", s.status,
                     s.started_at or "", s.finished_at or "", s.item_count if s.item_count is not None else "",
                     s.error or "", s.run_url or ""])
    return rows


@logged
def refresh_status():
    return _status_rows()


@logged
def first_load():
    SOURCE.discover_tasks()
    return _status_rows()


@logged
def check_connections():
    return [[c.feed, "OK" if c.ok else "Problem", c.account, c.verdict, c.fix] for c in SOURCE.check_all()]


@logged
def reload_config():
    """Picks up an edited token without restarting. The run buttons are fixed at start-up, so new feeds need a restart."""
    global SOURCE
    try:
        new = load_config()
    except ConfigError as e:
        log.error("Config not reloaded: %s", e)
        return f"Not reloaded, still using the old settings. {e}", _status_rows(), check_connections()
    if list(new["feeds"]) != FEED_NAMES:
        log.warning("Feeds changed from %s to %s: restart needed", FEED_NAMES, list(new["feeds"]))
        return "The list of feeds changed. Close this window and start the console again.", _status_rows(), check_connections()
    SOURCE = ApifySource(feeds_config=new["feeds"])
    SOURCE.discover_tasks()
    log.info("Config reloaded")
    return "Config reloaded.", _status_rows(), check_connections()


@logged
def run_all():
    results = SOURCE.run_all()
    return "\n".join(f"{feed}: {rid}" if rid.startswith("not started") else f"{feed}: started run {rid}" for feed, rid in results.items()), _status_rows()


@logged
def run_one(feed: str):
    try:
        run_id = SOURCE.run_feed(feed)
        msg = f"{feed}: started run {run_id}"
    except Exception as e:
        msg = f"{feed}: not started. {explain(e)}"
    return msg, _status_rows()


@logged
def redo_discovery():
    tasks = SOURCE.discover_tasks()
    return f"Known tasks: {tasks}", _status_rows()


def _schedule_rows():
    return [[s.schedule_id, s.feed or "(unmatched)", s.name, s.cron_expression, s.is_enabled]
            for s in SOURCE.list_schedules()]


def _schedule_note(text: str) -> str:
    return "\n".join([text, *(f"Couldn't read schedules for {e}" for e in SOURCE.schedule_errors)]).strip()


@logged
def refresh_schedules():
    rows = _schedule_rows()
    return _schedule_note("" if rows else "No schedules found."), rows


@logged
def toggle_schedule(schedule_id: str, enabled: bool):
    if not schedule_id:
        return "Pick a schedule ID from the table first.", _schedule_rows()
    SOURCE.set_schedule_enabled(schedule_id, enabled)
    return f"{schedule_id} enabled={enabled}", _schedule_rows()


@logged
def update_cron(schedule_id: str, cron_expression: str):
    if not schedule_id or not cron_expression:
        return "Need both a schedule ID and a cron expression.", _schedule_rows()
    SOURCE.set_schedule_cron(schedule_id, cron_expression)
    return f"{schedule_id} cron set to {cron_expression}", _schedule_rows()


with gr.Blocks(title="Job Alerter Console") as demo:
    gr.Markdown("# Job Alerter Console\nLocal viewer/trigger for the Apify searches. "
                "Closing this window doesn't pause anything live.")

    if CONFIG_ERROR:
        gr.Markdown(f"**Not configured yet:** {CONFIG_ERROR}")
    else:
        gr.Markdown(f"[Open the spreadsheet]({CONFIG['spreadsheet_url']}) · "
                     "[Open Apify console](https://console.apify.com/actors/tasks)")

        with gr.Tab("Run & status"):
            run_all_btn = gr.Button("Run all feeds", variant="primary")
            with gr.Row():
                feed_buttons = [gr.Button(f"Run {feed} only") for feed in FEED_NAMES]
            run_log = gr.Textbox(label="Last action", interactive=False, lines=2)
            status_table = gr.Dataframe(headers=STATUS_COLUMNS, interactive=False, wrap=True,
                                        column_widths=["6%", "15%", "11%", "12%", "12%", "7%", "22%", "15%"])
            with gr.Row():
                refresh_btn = gr.Button("Refresh status")
                rediscover_btn = gr.Button("Re-run task discovery")
            gr.Markdown("### Something not working?\nThis only reads from Apify. It never starts a run.")
            with gr.Row():
                check_btn = gr.Button("Check connections")
                reload_btn = gr.Button("Reload config")
            check_table = gr.Dataframe(headers=CHECK_COLUMNS, interactive=False, wrap=True,
                                       column_widths=["7%", "10%", "14%", "31%", "38%"])

            check_btn.click(check_connections, outputs=check_table)
            reload_btn.click(reload_config, outputs=[run_log, status_table, check_table])
            demo.load(first_load, outputs=status_table)
            run_all_btn.click(run_all, outputs=[run_log, status_table])
            for feed, btn in zip(FEED_NAMES, feed_buttons):
                btn.click(lambda f=feed: run_one(f), outputs=[run_log, status_table])
            refresh_btn.click(refresh_status, outputs=status_table)
            rediscover_btn.click(redo_discovery, outputs=[run_log, status_table])

        with gr.Tab("Schedules") as sched_tab:
            gr.Markdown("Edits Apify's own task schedules directly - there's no separate "
                        "scheduler in this console.")
            schedule_table = gr.Dataframe(
                headers=["Schedule ID", "Feed", "Name", "Cron", "Enabled"],
                interactive=False, wrap=True)
            with gr.Row():
                schedule_id_box = gr.Textbox(label="Schedule ID (copy from the table above)")
                cron_box = gr.Textbox(label="New cron expression")
            with gr.Row():
                enable_btn = gr.Button("Enable")
                disable_btn = gr.Button("Disable")
                set_cron_btn = gr.Button("Set cron expression")
            schedule_log = gr.Textbox(label="Last action", interactive=False)
            refresh_sched_btn = gr.Button("Refresh schedules")

            enable_btn.click(lambda sid: toggle_schedule(sid, True), inputs=schedule_id_box,
                              outputs=[schedule_log, schedule_table])
            disable_btn.click(lambda sid: toggle_schedule(sid, False), inputs=schedule_id_box,
                               outputs=[schedule_log, schedule_table])
            set_cron_btn.click(update_cron, inputs=[schedule_id_box, cron_box],
                                outputs=[schedule_log, schedule_table])
            refresh_sched_btn.click(refresh_schedules, outputs=[schedule_log, schedule_table])
            sched_tab.select(refresh_schedules, outputs=[schedule_log, schedule_table])

        with gr.Tab("Coming later"):
            gr.Markdown("Career-website monitoring and GPT supplementary searches plug in here "
                        "once built - see console/sources/. No UI rework needed for them.")

    with gr.Accordion("Log", open=bool(CONFIG_ERROR)):
        gr.Markdown(f"Saved in `{console_log.LOG_PATH}`. Apify tokens are never written to it, so it's safe to share for troubleshooting.")
        with gr.Row():
            problems = gr.Checkbox(label="Problems only", value=False)
            log_btn = gr.Button("Refresh log")
        log_view = gr.Code(value=console_log.recent, language=None, lines=18, label="Recent lines")
        log_btn.click(console_log.recent, inputs=problems, outputs=log_view)
        problems.change(console_log.recent, inputs=problems, outputs=log_view)

if __name__ == "__main__":
    demo.launch(inbrowser=True)
