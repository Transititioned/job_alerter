/** All CSVs in Drive with this exact name, oldest first. */
function findFeedFiles_(fileName) {
  const files = DriveApp.searchFiles(`title = '${fileName}' and trashed = false`);
  const fileList = [];
  while (files.hasNext()) fileList.push(files.next());
  return fileList.sort((a, b) => a.getLastUpdated().getTime() - b.getLastUpdated().getTime());
}

/**
 * Only the CSVs that still need processing. Apify adds a new file for each run, so there can be
 * several. A file counts as done once markFeedProcessed_ has recorded its timestamp.
 */
function selectUnprocessedFiles_(fileName, files) {
  const lastDone = Number(PropertiesService.getScriptProperties().getProperty(feedKey_(fileName))) || 0;
  const oldestAllowed = Date.now() - CONFIG.MAX_CSV_AGE_HOURS * 60 * 60 * 1000;
  return files.filter(file => {
    const updated = file.getLastUpdated().getTime();
    return updated > lastDone && updated >= oldestAllowed;
  });
}

function markFeedProcessed_(fileName, updatedMs) {
  PropertiesService.getScriptProperties().setProperty(feedKey_(fileName), String(updatedMs));
}

function feedKey_(fileName) {
  return 'lastProcessed_' + fileName;
}

/** Replaces the staging tab with this CSV. Returns the number of job rows. */
function importCSV(file, targetSheetName) {
  const sheet = getRequiredSheet_(targetSheetName);
  const name = file.getName();

  // Clear first, so a bad file can never leave the previous feed's rows behind.
  sheet.clearContents();

  const text = file.getBlob().getDataAsString().replace(/^\uFEFF/, "");
  const rows = text.trim() ? Utilities.parseCsv(text) : [];
  if (rows.length < 2) {
    Logger.log(`⚠️ ${name} has no job rows.`);
    return 0;
  }

  const headers = rows[0].map(h => String(h).trim().toLowerCase());
  if (headers.indexOf("title") === -1) {
    throw new Error(`${name} has no "title" column. Found: ${headers.slice(0, 20).join(", ")}`);
  }

  // setValues needs every row to be the same width.
  const width = Math.max.apply(null, rows.map(r => r.length));
  const padded = rows.map(r => r.concat(new Array(width - r.length).fill("")));
  ensureRows_(sheet, padded.length);
  sheet.getRange(1, 1, padded.length, width).setValues(padded);
  SpreadsheetApp.flush();
  Logger.log(`✅ Imported ${rows.length - 1} jobs from ${name} (${file.getLastUpdated()}).`);
  return rows.length - 1;
}

/** Bins superseded copies, keeping the newest. Call only after the feed was processed. */
function trashOldFeedFiles_(files) {
  files.slice(0, -1).forEach(file => {
    try {
      file.setTrashed(true);
    } catch (e) {
      Logger.log(`⚠️ Could not bin an old ${file.getName()}: ${e.message}`);
    }
  });
}

/** One email per outage when a feed stops arriving. Otherwise a failed delivery looks like "no new jobs". */
function warnIfFeedStale_(fileName, files) {
  const lastDone = Number(PropertiesService.getScriptProperties().getProperty(feedKey_(fileName))) || 0;
  const newest = files.length ? files[files.length - 1].getLastUpdated().getTime() : lastDone;
  if (!newest) {
    Logger.log(`ℹ️ ${fileName} has never been delivered.`);
    return;
  }
  const ageHours = (Date.now() - newest) / (60 * 60 * 1000);
  if (ageHours < CONFIG.FEED_WARNING_HOURS) return;

  sendWarningOnce_('staleWarning_' + fileName, String(newest),
    `⚠️ Job Alerter: ${fileName} has stopped arriving`,
    `The newest ${fileName} in Google Drive is ${Math.floor(ageHours / 24)} days old.\n\n` +
    `Check in Apify, in this order:\n` +
    `1. Did the task run on schedule and succeed?\n` +
    `2. Did its "Upload results to GDrive" integration run succeed? If it shows a Google sign-in ` +
    `error, reconnect the account under Settings > API & Integrations.\n\n` +
    `You won't get another email about this outage.`);
}

function getRequiredSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error(`Sheet tab "${name}" is missing.`);
  return sheet;
}
