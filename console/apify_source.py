"""
Thin wrapper over Apify's REST API (via the official apify-client package).

Reads results straight from Apify's dataset API instead of going through the Google Drive
upload integration - that upload step is the fragile link the Apps Script pipeline has been
failing on. This module never touches Google at all.

One ApifyClient per feed, not one shared client: feeds can live under different Apify
accounts, and a client only ever sees tasks/schedules/datasets belonging to its own token's
account. If two feeds really do share an account, their config entries just repeat the same
token - nothing here assumes accounts are distinct.
"""
from __future__ import annotations

from dataclasses import dataclass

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

    def __init__(self, feeds_config: dict[str, dict]):
        # feeds_config: {feed_name: {"apify_token": str, "task_id": str}}
        self.feeds = list(feeds_config.keys())
        self._clients: dict[str, ApifyClient] = {
            feed: ApifyClient(cfg["apify_token"]) for feed, cfg in feeds_config.items()
        }
        self._task_ids: dict[str, str] = {
            feed: cfg["task_id"] for feed, cfg in feeds_config.items() if cfg.get("task_id")
        }
        self._task_names: dict[str, str] = {}
        # Populated by list_schedules(); needed because a schedule ID is only meaningful
        # against the client/account it came from.
        self._schedule_feed: dict[str, str] = {}

    # --- Task discovery -----------------------------------------------

    def discover_tasks(self) -> dict[str, str]:
        """Matches each feed to a task by substring (case-insensitive) in that feed's OWN
        account. Overrides already set (e.g. from config) win; this only fills in the rest."""
        for feed in self.feeds:
            if feed in self._task_ids:
                continue
            try:
                tasks = self._clients[feed].tasks().list(limit=100).items
            except Exception as e:
                self._task_names[feed] = f"discovery failed: {e}"
                continue
            match = next((t for t in tasks if feed.lower() in t.get("name", "").lower()), None)
            if match:
                self._task_ids[feed] = match["id"]
                self._task_names[feed] = match["name"]

        for feed in self.feeds:
            self._task_names.setdefault(feed, self._task_ids.get(feed, "(not found)"))
        return dict(self._task_ids)

    @property
    def task_ids(self) -> dict[str, str]:
        return dict(self._task_ids)

    # --- Running --------------------------------------------------------

    def run_feed(self, feed: str) -> str:
        """Starts a run without waiting for it to finish. Returns the run ID."""
        task_id = self._task_ids.get(feed)
        if not task_id:
            raise ValueError(f"No Apify task known for feed '{feed}'. Run discovery or set task_id in config.")
        run = self._clients[feed].task(task_id).start()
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

        client = self._clients[feed]
        try:
            runs = client.task(task_id).runs().list(desc=True, limit=1).items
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
                item_count = client.dataset(dataset_id).get().get("itemCount")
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
        out = []
        self._schedule_feed.clear()
        for feed in self.feeds:
            task_id = self._task_ids.get(feed)
            try:
                schedules = self._clients[feed].schedules().list(limit=100).items
            except Exception:
                continue
            for sched in schedules:
                actions = sched.get("actions", [])
                matched_feed = feed if any(a.get("actorTaskId") == task_id for a in actions) else None
                self._schedule_feed[sched["id"]] = feed
                out.append(ScheduleInfo(
                    schedule_id=sched["id"],
                    name=sched.get("name", sched["id"]),
                    cron_expression=sched.get("cronExpression", ""),
                    is_enabled=sched.get("isEnabled", False),
                    feed=matched_feed,
                ))
        return out

    def _client_for_schedule(self, schedule_id: str) -> ApifyClient:
        feed = self._schedule_feed.get(schedule_id)
        if not feed:
            raise ValueError(f"Unknown schedule ID '{schedule_id}' - refresh the schedules table first.")
        return self._clients[feed]

    def set_schedule_enabled(self, schedule_id: str, enabled: bool) -> None:
        self._client_for_schedule(schedule_id).schedule(schedule_id).update(is_enabled=enabled)

    def set_schedule_cron(self, schedule_id: str, cron_expression: str) -> None:
        self._client_for_schedule(schedule_id).schedule(schedule_id).update(cron_expression=cron_expression)
