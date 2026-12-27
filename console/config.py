"""Loads console/config.local.json. Never commit that file - copy it from config.example.json.

Each feed has its own Apify token because they can live under different Apify accounts - a
single ApifyClient only ever sees the account its token belongs to. If two feeds genuinely share
one account, just repeat the same token value for both.
"""
import json
import re
from pathlib import Path

CONSOLE_DIR = Path(__file__).resolve().parent
LOCAL_CONFIG_PATH = CONSOLE_DIR / "config.local.json"
EXAMPLE_CONFIG_PATH = CONSOLE_DIR / "config.example.json"

PLACEHOLDER_PREFIX = "YOUR_"


class ConfigError(RuntimeError):
    pass


def load_config() -> dict:
    if not LOCAL_CONFIG_PATH.exists():
        raise ConfigError(
            f"Missing {LOCAL_CONFIG_PATH.name}. Copy {EXAMPLE_CONFIG_PATH.name} to "
            f"{LOCAL_CONFIG_PATH.name} in the console/ folder and fill in a token per feed."
        )
    raw = LOCAL_CONFIG_PATH.read_text(encoding="utf-8")
    # Forgiving of a trailing comma before } or ] - an easy slip when hand-editing in Notepad.
    raw = re.sub(r",(\s*[}\]])", r"\1", raw)
    try:
        config = json.loads(raw)
    except json.JSONDecodeError as e:
        raise ConfigError(f"{LOCAL_CONFIG_PATH.name} isn't valid JSON: {e}") from e

    feeds = config.get("feeds")
    if not feeds:
        raise ConfigError(f"{LOCAL_CONFIG_PATH.name} needs a \"feeds\" object with at least one feed.")

    unset = [name for name, feed in feeds.items()
             if not feed.get("apify_token") or feed["apify_token"].startswith(PLACEHOLDER_PREFIX)]
    if unset:
        raise ConfigError(
            f"Set a real apify_token for: {', '.join(unset)} in {LOCAL_CONFIG_PATH.name}."
        )
    for name, feed in feeds.items():
        feed.setdefault("task_id", "")

    config.setdefault("spreadsheet_url", "")
    return config
