/**
 * Runs the pipeline when "Apify Uploads" has a new file or an alert is still waiting to be sent.
 */
function newFileWatcher() {
  const folders = DriveApp.getFoldersByName(CONFIG.UPLOAD_FOLDER);
  if (!folders.hasNext()) {
    throw new Error("Could not find folder: " + CONFIG.UPLOAD_FOLDER);
  }

  const scriptProperties = PropertiesService.getScriptProperties();
  const lastProcessedTime = parseInt(scriptProperties.getProperty('lastProcessedTime'), 10) || 0;

  let latestFileTime = lastProcessedTime;
  const files = folders.next().getFiles();
  while (files.hasNext()) {
    latestFileTime = Math.max(latestFileTime, files.next().getLastUpdated().getTime());
  }

  const hasNewFiles = latestFileTime > lastProcessedTime;
  if (!hasNewFiles && getQueuedJobs_(getQueueSheet_()).length === 0) {
    console.log("✅ Scan complete. No new files found.");
    CONFIG.JOB_FILES.forEach(feed => warnIfFeedStale_(feed.name, findFeedFiles_(feed.name)));
    return;
  }

  // Throws if anything failed, which leaves the timestamp alone so the next scan retries.
  if (mainControl_TEST()) {
    scriptProperties.setProperty('lastProcessedTime', String(latestFileTime));
    console.log("✅ Scan complete. Timestamp updated.");
  }
}
