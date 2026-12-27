"""Loads console/config.local.json. Never commit that file - copy it from config.example.json."""
import json
from pathlib import Path

CONSOLE_DIR = Path(__file__).resolve().parent
LOCAL_CONFIG_PATH = CONSOLE_DIR / "config.local.json"
EXAMPLE_CONFIG_PATH = CONSOLE_DIR / "config.example.json"


class ConfigError(RuntimeError):
    pass


def load_config() -> dict:
    if not LOCAL_CONFIG_PATH.exists():
        raise ConfigError(
            f"Missing {LOCAL_CONFIG_PATH.name}. Copy {EXAMPLE_CONFIG_PATH.name} to "
            f"{LOCAL_CONFIG_PATH.name} in the console/ folder and fill in apify_token."
        )
    config = json.loads(LOCAL_CONFIG_PATH.read_text(encoding="utf-8"))
    token = config.get("apify_token", "")
    if not token or token == "YOUR_APIFY_TOKEN_HERE":
        raise ConfigError(f"Set a real apify_token in {LOCAL_CONFIG_PATH.name}.")
    config.setdefault("feeds", ["AI", "PM", "GRC"])
    config.setdefault("feed_task_overrides", {})
    return config
