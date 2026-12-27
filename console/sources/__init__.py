"""
Modular search sources. ApifySource (in apify_source.py, one level up) is the only real one
today. These two are placeholders so the console's UI and run/status plumbing don't need to
change shape when those modules get built - just implement the same methods a source needs
(run_feed, get_status / get_all_statuses) and wire it into console/app.py.
"""
