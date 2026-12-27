"""
Placeholder for direct career-website monitoring (no Apify in between).

Not implemented yet. When it is, give it the same shape ApifySource uses:
  run_feed(feed) -> opaque run/check ID
  get_status(feed) -> FeedStatus-like object (reuse apify_source.FeedStatus if the fields fit)
so console/app.py can list it alongside the Apify feeds without UI changes.
"""
