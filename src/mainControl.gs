/**
 * Runs every feed, then sends one alert for everything still queued.
 * One feed failing doesn't stop the others, but the run ends with an error so that
 * Google records it as failed and sends its trigger-failure email.
 */
function mainControl_TEST() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log("⏳ Another run is in progress. Leaving it to finish.");
    return false;
  }

  try {
    const errors = [];
    const attempt = (label, action) => {
      try {
        action();
      } catch (error) {
        Logger.log(`❌ ERROR in ${label}: ${error.message}`);
        errors.push(`${label}: ${error.message}`);
      }
    };

    CONFIG.JOB_FILES.forEach(feed => attempt(feed.name, () => processFeed_(feed)));
    attempt("Notification", notify_for_New_Jobs);
    attempt("Report cleanup", () => cleanUpOldBatches(CONFIG.REPORT_TABS_TO_KEEP));

    if (errors.length > 0) throw new Error(`Job Alerter: ${errors.join(" | ")}`);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function processFeed_(feed) {
  Logger.log(`=== 🚀 PROCESSING: ${feed.name} ===`);
  const files = findFeedFiles_(feed.name);
  warnIfFeedStale_(feed.name, files);

  const unprocessed = selectUnprocessedFiles_(feed.name, files);
  if (unprocessed.length === 0) {
    Logger.log(`ℹ️ Nothing new for ${feed.name}.`);
    return;
  }

  unprocessed.forEach(file => {
    const updated = file.getLastUpdated().getTime();
    if (importCSV(file, CONFIG.SHEET_IMPORT) > 0) {
      if (feed.type === 'AI') {
        applyAiJobsFilter();
      } else if (feed.type === 'GRC') {
        applyGrcJobsFilter();
      } else {
        applyBasePmLogic();
      }
      SpreadsheetApp.flush();
      runDedupeAndScore();
    }
    markFeedProcessed_(feed.name, updated);
  });

  trashOldFeedFiles_(files);
}
