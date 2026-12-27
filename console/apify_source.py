"""
Thin wrapper over Apify's REST API (via the official apify-client package).

Reads results straight from Apify's dataset API instead of going through the Google Drive
upload integration - that upload step is the fragile link the Apps Script pipeline has been
failing on. This module never touches Google at all.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone

from apify_client import ApifyClient


@dataclass
class FeedStatus:
    feed: str
    task_id: str | None
    task_name: str | None = None
    status: str = "unknown"
    started_at: str | None = None
    finished_at: str | None = None
    item_count: int | None = None
    error: str | None = None
    run_url: str | None = None


@dataclass
class ScheduleInfo:
    schedule_id: str
    name: str
    cron_expression: str
    is_enabled: bool
    feed: str | None = None


class ApifySource:
    """One instance per console session. Holds no state Google cares about."""

    def __init__(self, token: str, feeds: list[str], feed_task_overrides: dict[str, str] | None = None):
        self.client = ApifyClient(token)
        self.feeds = feeds
        self._task_ids: dict[str, str] = dict(feed_task_overrides or {})
        self._task_names: dict[str, str] = {}

    # --- Task discovery -----------------------------------------------

    def discover_tasks(self) -> dict[str, str]:
        """Matches each feed name to a task by substring (case-insensitive) in the task's name.
        Overrides already set (e.g. from config) win; this only fills in what's still missing."""
        try:
            tasks = self.client.tasks().list(limit=100).items
        except Exception as e:
            return {feed: f"discovery failed: {e}" for feed in self.feeds if feed not in self._task_ids}

        for task in tasks:
            name = task.get("name", "")
            for feed in self.feeds:
                if feed in self._task_ids:
                    continue
                if feed.lower() in name.lower():
                    self._task_ids[feed] = task["id"]
                    self._task_names[feed] = name
        for feed in self.feeds:
            self._task_names.setdefault(feed, self._task_ids.get(feed, ""))
        return dict(self._task_ids)

    @property
    def task_ids(self) -> dict[str, str]:
        return dict(self._task_ids)

    # --- Running --------------------------------------------------------

    def run_feed(self, feed: str) -> str:
        """Starts a run without waiting for it to finish. Returns the run ID."""
        task_id = self._task_ids.get(feed)
        if not task_id:
            raise ValueError(f"No Apify task known for feed '{feed}'. Run discovery or set an override.")
        run = self.client.task(task_id).start()
        return run["id"]

    def run_all(self) -> dict[str, str]:
        results = {}
        for feed in self.feeds:
            try:
                results[feed] = self.run_feed(feed)
            except Exception as e:
                results[feed] = f"error: {e}"
        return results

    # --- Status -----------------------------------------------------------

    def get_status(self, feed: str) -> FeedStatus:
        task_id = self._task_ids.get(feed)
        if not task_id:
            return FeedStatus(feed=feed, task_id=None, error="No task discovered for this feed yet.")

        try:
            runs = self.client.task(task_id).runs().list(desc=True, limit=1).items
        except Exception as e:
            return FeedStatus(feed=feed, task_id=task_id, task_name=self._task_names.get(feed), error=str(e))

        if not runs:
            return FeedStatus(feed=feed, task_id=task_id, task_name=self._task_names.get(feed),
                               status="never run")

        run = runs[0]
        item_count = None
        dataset_id = run.get("defaultDatasetId")
        if dataset_id:
            try:
                item_count = self.client.dataset(dataset_id).get().get("itemCount")
            except Exception:
                pass

        return FeedStatus(
            feed=feed,
            task_id=task_id,
            task_name=self._task_names.get(feed),
            status=run.get("status", "unknown"),
            started_at=run.get("startedAt"),
            finished_at=run.get("finishedAt"),
            item_count=item_count,
            error=run.get("statusMessage") if run.get("status") == "FAILED" else None,
            run_url=f"https://console.apify.com/actors/runs/{run.get('id')}" if run.get("id") else None,
        )

    def get_all_statuses(self) -> list[FeedStatus]:
        return [self.get_status(feed) for feed in self.feeds]

    # --- Schedules (best-effort: Apify's schedule shape is matched loosely) ---

    def list_schedules(self) -> list[ScheduleInfo]:
        try:
            schedules = self.client.schedules().list(limit=100).items
        except Exception:
            return []

        task_id_to_feed = {v: k for k, v in self._task_ids.items()}
        out = []
        for sched in schedules:
            actions = sched.get("actions", [])
            matched_feed = None
            for action in actions:
                task_id = action.get("actorTaskId")
                if task_id in task_id_to_feed:
                    matched_feed = task_id_to_feed[task_id]
                    break
            out.append(ScheduleInfo(
                schedule_id=sched["id"],
                name=sched.get("name", sched["id"]),
                cron_expression=sched.get("cronExpression", ""),
                is_enabled=sched.get("isEnabled", False),
                feed=matched_feed,
            ))
        return out

    def set_schedule_enabled(self, schedule_id: str, enabled: bool) -> None:
        self.client.schedule(schedule_id).update(is_enabled=enabled)

    def set_schedule_cron(self, schedule_id: str, cron_expression: str) -> None:
        self.client.schedule(schedule_id).update(cron_expression=cron_expression)
