/**
 * Emails every job in Alert_Queue. Jobs leave the queue only after their email is accepted,
 * so a failed send is retried on the next run instead of being lost.
 */
function notify_for_New_Jobs() {
  const queueSheet = getQueueSheet_();
  const total = getQueuedJobs_(queueSheet).length;
  if (total === 0) return 0;

  if (MailApp.getRemainingDailyQuota() < 1) {
    throw new Error(`Daily email quota used up. ${total} jobs stay queued for the next run.`);
  }

  // Best jobs first, so they are in the first email.
  const jobs = getQueuedJobs_(queueSheet).sort((a, b) => a[1] - b[1] || b[0] - a[0]);
  writeQueue_(queueSheet, jobs);

  // The report is a convenience. If it fails, still send the jobs.
  let link;
  try {
    link = buildJobReport(jobs).link;
  } catch (e) {
    Logger.log(`⚠️ Report tab failed, sending without it: ${e.message}`);
    link = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  }

  while (jobs.length > 0) {
    const batch = jobs.slice(0, CONFIG.JOBS_PER_EMAIL);
    dispatchMessage(link, batch.length, batch);
    jobs.splice(0, batch.length);
    writeQueue_(queueSheet, jobs);
  }

  Logger.log(`📢 Notification dispatched for ${total} jobs.`);
  return total;
}

function getQueueSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHEET_QUEUE);
  if (!sheet) sheet = ss.insertSheet(CONFIG.SHEET_QUEUE);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, CONFIG.COL_COUNT).setValues([
      ["Score", "Priority", "Suggested_Resume", "Title", "Company", "Listed", "Link", "Job_ID"]
    ]);
  }
  return sheet;
}

function getQueuedJobs_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, CONFIG.COL_COUNT).getValues();
}

/** Writes the remaining jobs before clearing the tail, so an interruption can repeat a job but not drop one. */
function writeQueue_(sheet, jobs) {
  const oldCount = sheet.getLastRow() - 1;
  if (jobs.length > 0) {
    sheet.getRange(2, 1, jobs.length, CONFIG.COL_COUNT).setValues(jobs);
  }
  if (oldCount > jobs.length) {
    sheet.getRange(2 + jobs.length, 1, oldCount - jobs.length, CONFIG.COL_COUNT).clearContent();
  }
  SpreadsheetApp.flush();
}
