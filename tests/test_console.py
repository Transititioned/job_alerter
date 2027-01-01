"""The console against a stand-in Apify server, through the real apify-client. Run: python -m pytest tests/test_console.py"""
import importlib
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "console"))
import config as config_module  # noqa: E402
import console_log  # noqa: E402
from apify_source import ApifySource  # noqa: E402

GOOD, GOOD2, LIMITED, BAD = ("apify_api_" + x * 20 for x in "GHLB")
OWNER = {GOOD: "one", GOOD2: "two", LIMITED: "one"}
TASKS = {"taskAI": "one", "taskPM": "two"}


class Apify(BaseHTTPRequestHandler):
    calls = []
    slow_start = False

    def reply(self, status, body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def error(self, status, kind, message):
        self.reply(status, {"error": {"type": kind, "message": message}})

    def handle_any(self):
        token = self.headers.get("Authorization", "").removeprefix("Bearer ")
        path = self.path.split("?")[0].removeprefix("/v2")
        Apify.calls.append((self.command, path, token))
        if token not in OWNER:
            return self.error(401, "user-or-token-not-found", "User was not found or authentication token is not valid")
        if token == LIMITED:
            return self.error(403, "insufficient-permissions", "Insufficient permissions. Make sure you're passing a correct API token and that it has the required permissions.")
        me = OWNER[token]
        page = lambda items: self.reply(200, {"data": {"items": items, "total": len(items), "offset": 0, "limit": 100, "count": len(items), "desc": False}})
        if path == "/users/me":
            return self.reply(200, {"data": {"username": me}})
        if path == "/actor-tasks":
            return page([{"id": t, "name": t.lower() + "-search"} for t, o in TASKS.items() if o == me])
        if path == "/schedules":
            return page([])
        if path.startswith("/actor-tasks/"):
            task = path.split("/")[2]
            if TASKS.get(task) != me:
                return self.error(404, "record-not-found", "Actor task was not found")
            if self.command == "POST":
                if Apify.slow_start:
                    return self.error(500, "internal-error", "Try later")
                return self.reply(201, {"data": {"id": "run1"}})
            if path.endswith("/runs"):
                return page([{"id": "run0", "status": "SUCCEEDED", "defaultDatasetId": "ds"}])
            return self.reply(200, {"data": {"id": task, "name": task.lower() + "-search"}})
        if path == "/datasets/ds":
            return self.reply(200, {"data": {"itemCount": 42}})
        return self.error(404, "record-not-found", "Nothing here")

    do_GET = do_POST = do_PUT = handle_any

    def log_message(self, *a):
        pass


@pytest.fixture
def api(tmp_path):
    Apify.calls.clear()
    Apify.slow_start = False
    console_log._recent.clear()
    console_log.setup(tmp_path / "logs" / "console.log")
    s = ThreadingHTTPServer(("127.0.0.1", 0), Apify)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield lambda **feeds: ApifySource({f: {"apify_token": t, "task_id": i} for f, (t, i) in feeds.items()}, api_url=f"http://127.0.0.1:{s.server_port}")
    s.shutdown()


def test_working_feed(api):
    s = api(AI=(GOOD, "taskAI"), PM=(GOOD2, "taskPM"))
    assert [(c.ok, c.account) for c in s.check_all()] == [(True, "one"), (True, "two")]
    assert not [c for c in Apify.calls if c[0] != "GET"], "a check never starts a run"
    assert (s.get_status("AI").status, s.get_status("AI").item_count) == ("SUCCEEDED", 42)
    assert s.run_all() == {"AI": "run1", "PM": "run1"}


def test_limited_token_like_the_one_reported(api):
    s = api(AI=(LIMITED, "taskAI"), PM=(LIMITED, "taskPM"))
    c = s.check("AI")
    assert not c.ok and "limited permissions" in c.verdict and "Limit token permissions" in c.fix
    assert "403 insufficient-permissions" in s.get_status("AI").error
    assert s.run_all()["AI"].startswith("not started")
    s.list_schedules()
    assert len(s.schedule_errors) == 2, "schedule errors used to vanish"


def test_bad_swapped_and_wrong_account_tokens(api):
    assert "doesn't recognise" in api(AI=(BAD, "taskAI")).check("AI").verdict
    assert "behind the PM token" in api(AI=(GOOD2, "taskAI"), PM=(GOOD, "taskPM")).check("AI").verdict
    c = api(AI=(GOOD2, "taskAI")).check("AI")
    assert "taskpm-search" in c.verdict and "different Apify account" in c.fix


def test_no_network(api):
    s = ApifySource({"AI": {"apify_token": GOOD, "task_id": "taskAI"}}, api_url="http://127.0.0.1:9")
    c = s.check("AI")
    assert "Couldn't reach Apify" in c.verdict and "firewall" in c.fix


def test_a_failed_start_is_sent_once(api):
    s = api(AI=(GOOD, "taskAI"))
    Apify.slow_start = True
    assert s.run_all()["AI"].startswith("not started")
    assert len([c for c in Apify.calls if c[0] == "POST"]) == 1


def test_log_has_each_request_and_no_token(api, tmp_path):
    s = api(AI=(LIMITED, "taskAI"))
    s.check("AI")
    console_log.hide("plain-secret-value")
    console_log.log.error("odd: %s Authorization: Bearer abc.def token=xyz plain-secret-value", LIMITED)
    try:
        raise ValueError(LIMITED)
    except ValueError:
        console_log.log.exception("trace")
    text = (tmp_path / "logs" / "console.log").read_text("utf-8")
    assert "GET /v2/actor-tasks/taskAI -> 403" in text and "insufficient-permissions" in text and "Traceback" in text
    for shown in (text, console_log.recent()):
        assert not any(x in shown for x in (LIMITED, "abc.def", "token=xyz", "plain-secret-value"))
    assert " DEBUG " not in console_log.recent(True) and "ERROR" in console_log.recent(True)


def write(tmp_path, monkeypatch, text):
    f = tmp_path / "config.local.json"
    f.write_bytes(text)
    monkeypatch.setattr(config_module, "LOCAL_CONFIG_PATH", f)


def test_config_forgives_notepad_and_missing_feeds(tmp_path, monkeypatch):
    write(tmp_path, monkeypatch, b"\xef\xbb\xbf" + json.dumps({"feeds": {"AI": {"apify_token": f" {GOOD}\n", "task_id": "t "}, "GRC": {"apify_token": "YOUR_X"}}}).encode())
    assert config_module.load_config()["feeds"] == {"AI": {"apify_token": GOOD, "task_id": "t"}}
    write(tmp_path, monkeypatch, b'{"feeds": {"AI": {"apify_token": "YOUR_X"}}}')
    with pytest.raises(config_module.ConfigError):
        config_module.load_config()


def test_reload_swaps_in_a_fixed_token(api, tmp_path, monkeypatch):
    pytest.importorskip("gradio")
    cfg = lambda t: json.dumps({"feeds": {"AI": {"apify_token": t, "task_id": "taskAI"}}}).encode()
    write(tmp_path, monkeypatch, cfg(LIMITED))
    monkeypatch.setattr(console_log, "LOG_PATH", tmp_path / "app.log")
    sys.modules.pop("app", None)
    app = importlib.import_module("app")
    base = api(AI=(LIMITED, "taskAI"))
    url = str(base._clients["AI"].base_url).removesuffix("/v2")
    monkeypatch.setattr(app, "ApifySource", lambda feeds_config: ApifySource(feeds_config, api_url=url))
    app.SOURCE = base
    assert app.check_connections()[0][1] == "Problem"
    write(tmp_path, monkeypatch, cfg(GOOD))
    message, status, checks = app.reload_config()
    assert message == "Config reloaded." and status[0][2] == "SUCCEEDED" and checks[0][1] == "OK"
    write(tmp_path, monkeypatch, b"{broken")
    assert "still using the old settings" in app.reload_config()[0]
