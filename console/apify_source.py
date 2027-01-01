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

import time
from dataclasses import dataclass

import httpx
from apify_client import ApifyClient

from console_log import log, redact

TOKENS_PAGE = "https://console.apify.com/settings/integrations"


def explain(e: Exception) -> str:
    """One line for the screen and the log: Apify's own words plus its status and error type."""
    status, kind = getattr(e, "status_code", None), getattr(e, "type", None)
    if status:
        return redact(f"{getattr(e, 'message', None) or e} [{status} {kind or 'no type given'}]")
    if isinstance(e, httpx.TimeoutException):
        return f"Apify didn't answer in time [{type(e).__name__}]"
    if isinstance(e, httpx.TransportError):
        return redact(f"Couldn't reach Apify: {e} [{type(e).__name__}]")
    return redact(f"{e} [{type(e).__name__}]")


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


@dataclass
class Check:
    feed: str
    ok: bool
    account: str
    verdict: str
    fix: str = ""


class ApifySource:
    """One instance per console session. Holds no state Google cares about."""

    def __init__(self, feeds_config: dict[str, dict], api_url: str | None = None):
        # feeds_config: {feed_name: {"apify_token": str, "task_id": str}}
        self.feeds = list(feeds_config.keys())
        self._clients: dict[str, ApifyClient] = {
            feed: self._client(feed, cfg["apify_token"], api_url, retries=2) for feed, cfg in feeds_config.items()
        }
        # Starting a run is never retried: a slow reply could otherwise start, and bill, a second one.
        self._starters: dict[str, ApifyClient] = {
            feed: self._client(feed, cfg["apify_token"], api_url, retries=0) for feed, cfg in feeds_config.items()
        }
        self._task_ids: dict[str, str] = {
            feed: cfg["task_id"] for feed, cfg in feeds_config.items() if cfg.get("task_id")
        }
        self._task_names: dict[str, str] = {}
        # Populated by list_schedules(); needed because a schedule ID is only meaningful
        # against the client/account it came from.
        self._schedule_feed: dict[str, str] = {}
        self.schedule_errors: list[str] = []

    @staticmethod
    def _client(feed: str, token: str, api_url: str | None, retries: int) -> ApifyClient:
        """A client that logs every request. Headers, which hold the token, are never logged."""
        client = ApifyClient(token, api_url=api_url, max_retries=retries, timeout_secs=30)
        client.http_client.max_retries = retries          # set here too, because the constructor reads 0 as "use the default of 8"

        def sent(request):
            request.extensions["lotus_start"] = time.monotonic()

        def received(response):
            ms = (time.monotonic() - response.request.extensions.get("lotus_start", time.monotonic())) * 1000
            line = f"{feed}: {response.request.method} {response.request.url.path} -> {response.status_code} in {ms:.0f} ms"
            if response.status_code < 400:
                log.debug(line)
                return
            response.read()
            try:
                error = response.json()["error"]
                line += f" {error.get('type')}: {error.get('message')}"
            except (ValueError, KeyError, TypeError, AttributeError):
                line += f" {response.text[:300]}"
            log.warning(line)

        client.http_client.httpx_client.event_hooks = {"request": [sent], "response": [received]}
        return client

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
                self._task_names[feed] = f"discovery failed: {explain(e)}"
                log.error("%s: task discovery failed: %s", feed, explain(e))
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

    # --- Connection check (reads only, never starts a run) ---------------

    def _try(self, call) -> tuple[object, Exception | None]:
        try:
            return call(), None
        except Exception as e:
            return None, e

    def check(self, feed: str) -> Check:
        """Works out why a feed can or can't be used, in an order that separates the likely causes."""
        client, task_id = self._clients[feed], self._task_ids.get(feed)
        me, me_error = self._try(lambda: client.user("me").get())
        account = (me or {}).get("username") or ("no such user" if not me and not me_error else "not shown to this token")

        def done(ok: bool, verdict: str, fix: str = "") -> Check:
            (log.info if ok else log.error)("%s: check: account=%s. %s %s", feed, account, verdict, fix)
            return Check(feed, ok, account, verdict, fix)

        if me_error is not None and not getattr(me_error, "status_code", None):
            return done(False, explain(me_error), "Check your internet connection, VPN or firewall.")
        if getattr(me_error, "status_code", None) == 401:
            account = "none"
            return done(False, "Apify doesn't recognise this token. It's mistyped, expired or deleted.",
                        f"Copy the token again from {TOKENS_PAGE} into config.local.json, then press Reload config.")
        if not task_id:
            return done(False, "No task is known for this feed.", "Set task_id in config.local.json, or press Re-run task discovery.")

        task, task_error = self._try(lambda: client.task(task_id).get())
        if task:
            _, runs_error = self._try(lambda: client.task(task_id).runs().list(desc=True, limit=1))
            if runs_error:
                return done(False, f"The token can open the task but not its runs. {explain(runs_error)}",
                            "Use a token without limited permissions, or let this one read the task's runs.")
            return done(True, f"Connected to task {task.get('name', task_id)}. Permission to start runs is only proved by starting one.")

        status = getattr(task_error, "status_code", None)
        if task_error is not None and status not in (401, 403, 404):
            return done(False, explain(task_error), "Apify may be having trouble. Try again shortly.")

        for other in self.feeds:
            if other != feed and self._try(lambda c=self._clients[other]: c.task(task_id).get())[0]:
                return done(False, f"This task belongs to the account behind the {other} token.",
                            f"The tokens may be swapped. Use the {other} token for {feed}, or swap them.")

        tasks, list_error = self._try(lambda: client.tasks().list(limit=100).items)
        if list_error is None:
            names = ", ".join(t.get("name", t.get("id", "?")) for t in tasks) or "none"
            if any(t.get("id") == task_id for t in tasks):
                return done(False, "The token can see that the task exists, but isn't allowed to open it.",
                            f"Give it Read on the task and Run on the task's Actor at {TOKENS_PAGE}, or use a token without limited permissions.")
            return done(False, f"Task {task_id} isn't among the tasks this token can see: {names}.",
                        "The token is probably from a different Apify account, or the task was deleted. Use a token from the account that owns the task, or correct task_id.")
        if getattr(list_error, "status_code", None) == 403:
            return done(False, "Apify recognises the token, but it has limited permissions that don't cover this task.",
                        f"At {TOKENS_PAGE}, turn off Limit token permissions for it, or give it Read on the task and Run on the task's Actor. If it's still refused, "
                        "check that the token is from the account that owns the task.")
        return done(False, explain(task_error or list_error), "See the log for each request.")

    def check_all(self) -> list[Check]:
        return [self.check(feed) for feed in self.feeds]

    # --- Running --------------------------------------------------------

    def run_feed(self, feed: str) -> str:
        """Starts a run without waiting for it to finish. Returns the run ID."""
        task_id = self._task_ids.get(feed)
        if not task_id:
            raise ValueError(f"No Apify task known for feed '{feed}'. Run discovery or set task_id in config.")
        log.info("%s: starting task %s", feed, task_id)
        try:
            run = self._starters[feed].task(task_id).start()
        except Exception as e:
            log.error("%s: run not started: %s", feed, explain(e))
            if isinstance(e, httpx.TimeoutException):
                raise RuntimeError("Apify didn't answer in time. The run may have started, so refresh the status before you try again.") from e
            raise
        log.info("%s: started run %s", feed, run["id"])
        return run["id"]

    def run_all(self) -> dict[str, str]:
        results = {}
        for feed in self.feeds:
            try:
                results[feed] = self.run_feed(feed)
            except Exception as e:
                results[feed] = f"not started. {explain(e)}"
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
            return FeedStatus(feed=feed, task_id=task_id, task_name=self._task_names.get(feed), error=explain(e))

        if not runs:
            return FeedStatus(feed=feed, task_id=task_id, task_name=self._task_names.get(feed),
                               status="never run")

        run = runs[0]
        item_count = None
        dataset_id = run.get("defaultDatasetId")
        if dataset_id:
            try:
                item_count = (client.dataset(dataset_id).get() or {}).get("itemCount")
            except Exception as e:
                log.warning("%s: no item count: %s", feed, explain(e))

        return FeedStatus(
            feed=feed,
            task_id=task_id,
            task_name=self._task_names.get(feed),
            status=run.get("status", "unknown"),
            started_at=run.get("startedAt"),
            finished_at=run.get("finishedAt"),
            item_count=item_count,
            error=run.get("statusMessage") if run.get("status") in ("FAILED", "TIMED-OUT", "ABORTED") else None,
            run_url=f"https://console.apify.com/actors/runs/{run.get('id')}" if run.get("id") else None,
        )

    def get_all_statuses(self) -> list[FeedStatus]:
        return [self.get_status(feed) for feed in self.feeds]

    # --- Schedules (best-effort: Apify's schedule shape is matched loosely) ---

    def list_schedules(self) -> list[ScheduleInfo]:
        out = []
        self._schedule_feed.clear()
        self.schedule_errors = []
        for feed in self.feeds:
            task_id = self._task_ids.get(feed)
            try:
                schedules = self._clients[feed].schedules().list(limit=100).items
            except Exception as e:
                self.schedule_errors.append(f"{feed}: {explain(e)}")
                log.error("%s: schedules not read: %s", feed, explain(e))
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
        log.info("Schedule %s enabled=%s", schedule_id, enabled)

    def set_schedule_cron(self, schedule_id: str, cron_expression: str) -> None:
        self._client_for_schedule(schedule_id).schedule(schedule_id).update(cron_expression=cron_expression)
        log.info("Schedule %s cron=%s", schedule_id, cron_expression)
