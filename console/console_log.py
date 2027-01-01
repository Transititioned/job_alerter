"""Logging for the console: a rotating file, the terminal, and a recent-lines view for the Log tab.

Apify tokens never reach any of the three. Known tokens are blanked by value, and anything that looks
like an Apify token or an Authorization header is blanked by shape.
"""
from __future__ import annotations

import logging
import re
import sys
from collections import deque
from logging.handlers import RotatingFileHandler
from pathlib import Path

LOG_PATH = Path(__file__).resolve().parent / "logs" / "console.log"
log = logging.getLogger("lotus")

_secrets: set[str] = set()
_recent: deque[str] = deque(maxlen=2000)
_SHAPES = re.compile(r"apify_(?:api|proxy|ui)_\w+|(?i:bearer)\s+[\w.-]+|(?i:token)=[^&\s\"']+")


def hide(secret: str) -> None:
    if secret and len(secret) >= 6:
        _secrets.add(secret)


def redact(text: str) -> str:
    for s in sorted(_secrets, key=len, reverse=True):
        text = text.replace(s, "[hidden]")
    return _SHAPES.sub("[hidden]", text)


class _Formatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))             # after formatting, so tracebacks are covered too


class _Recent(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        _recent.append(self.format(record))


def setup(path: Path = LOG_PATH) -> None:
    for h in list(log.handlers):
        log.removeHandler(h)
        h.close()
    fmt = _Formatter("%(asctime)s %(levelname)-7s %(message)s", "%Y-%m-%d %H:%M:%S")
    handlers: list[tuple[logging.Handler, int]] = [(_Recent(), logging.DEBUG), (logging.StreamHandler(sys.stdout), logging.INFO)]
    try:
        path.parent.mkdir(exist_ok=True)
        handlers.append((RotatingFileHandler(path, maxBytes=1_000_000, backupCount=3, encoding="utf-8"), logging.DEBUG))
    except OSError as e:
        print(f"Can't write {path}: {e}. Logging to this window only.")
    for h, level in handlers:
        h.setLevel(level)
        h.setFormatter(fmt)
        log.addHandler(h)
    log.setLevel(logging.DEBUG)
    log.propagate = False


def recent(problems_only: bool = False, lines: int = 300) -> str:
    rows = [r for r in _recent if not problems_only or re.match(r"\S+ \S+ (WARNING|ERROR|CRITICAL)", r)]
    return "\n".join(rows[-lines:]) or "Nothing logged yet."
