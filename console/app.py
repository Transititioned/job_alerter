"""
Job Alerter console - local-only Gradio UI.

Run via run_console.bat, or directly with: python app.py
Reads results straight from Apify (see apify_source.py) - no Drive, no Google credential needed
for this view. Closing this window has no effect on the Apify schedules or the Apps Script
trigger; it's a pure viewer/trigger, nothing lives here that automation depends on.
"""
import gradio as gr

from apify_source import ApifySource, FeedStatus
from config import ConfigError, load_config

try:
    CONFIG = load_config()
    CONFIG_ERROR = None
except ConfigError as e:
    CONFIG = None
    CONFIG_ERROR = str(e)

SOURCE: ApifySource | None = None
if CONFIG:
    SOURCE = ApifySource(
        token=CONFIG["apify_token"],
        feeds=CONFIG["feeds"],
        feed_task_overrides=CONFIG["feed_task_overrides"],
    )
    SOURCE.discover_tasks()

STATUS_COLUMNS = ["Feed", "Task", "Status", "Started", "Finished", "Items", "Error", "Run URL"]


def _status_rows() -> list[list]:
    rows = []
    for s in SOURCE.get_all_statuses():
        rows.append([s.feed, s.task_name or s.task_id or "(not found)", s.status,
                     s.started_at or "", s.finished_at or "", s.item_count if s.item_count is not None else "",
                     s.error or "", s.run_url or ""])
    return rows


def refresh_status():
    return _status_rows()


def run_all():
    results = SOURCE.run_all()
    summary = "\n".join(f"{feed}: {rid}" for feed, rid in results.items())
    return f"Started:\n{summary}", _status_rows()


def run_one(feed: str):
    try:
        run_id = SOURCE.run_feed(feed)
        msg = f"{feed}: started run {run_id}"
    except Exception as e:
        msg = f"{feed}: {e}"
    return msg, _status_rows()


def redo_discovery():
    tasks = SOURCE.discover_tasks()
    return f"Known tasks: {tasks}", _status_rows()


def _schedule_rows():
    return [[s.schedule_id, s.feed or "(unmatched)", s.name, s.cron_expression, s.is_enabled]
            for s in SOURCE.list_schedules()]


def toggle_schedule(schedule_id: str, enabled: bool):
    if not schedule_id:
        return "Pick a schedule ID from the table first.", _schedule_rows()
    SOURCE.set_schedule_enabled(schedule_id, enabled)
    return f"{schedule_id} enabled={enabled}", _schedule_rows()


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
                feed_buttons = [gr.Button(f"Run {feed} only") for feed in CONFIG["feeds"]]
            run_log = gr.Textbox(label="Last action", interactive=False)
            status_table = gr.Dataframe(headers=STATUS_COLUMNS, value=_status_rows(), interactive=False)
            with gr.Row():
                refresh_btn = gr.Button("Refresh status")
                rediscover_btn = gr.Button("Re-run task discovery")

            run_all_btn.click(run_all, outputs=[run_log, status_table])
            for feed, btn in zip(CONFIG["feeds"], feed_buttons):
                btn.click(lambda f=feed: run_one(f), outputs=[run_log, status_table])
            refresh_btn.click(refresh_status, outputs=status_table)
            rediscover_btn.click(redo_discovery, outputs=[run_log, status_table])

        with gr.Tab("Schedules"):
            gr.Markdown("Edits Apify's own task schedules directly - there's no separate "
                        "scheduler in this console.")
            schedule_table = gr.Dataframe(
                headers=["Schedule ID", "Feed", "Name", "Cron", "Enabled"],
                value=_schedule_rows(), interactive=False)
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
            refresh_sched_btn.click(lambda: _schedule_rows(), outputs=schedule_table)

        with gr.Tab("Coming later"):
            gr.Markdown("Career-website monitoring and GPT supplementary searches plug in here "
                        "once built - see console/sources/. No UI rework needed for them.")

if __name__ == "__main__":
    demo.launch(inbrowser=True)
