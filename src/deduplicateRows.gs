/**
 * Adds jobs not seen before to Jobs_MASTER and queues them for the alert email.
 * Returns the new rows: [Score, Priority, Resume, Title, Company, Listed, Link, Job_ID].
 */
function runDedupeAndScore() {
  const sourceSheet = getRequiredSheet_(CONFIG.SHEET_IMPORT);
  const masterSheet = getRequiredSheet_(CONFIG.SHEET_MASTER);
  if (sourceSheet.getLastRow() < 2) return [];

  const data = sourceSheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).toLowerCase().trim());

  const titleIdx = headers.indexOf("title");
  const incIdx = headers.indexOf("included");
  const grcResumeIdx = headers.indexOf("grc_resume");
  const idIdx = findHeader_(headers, ["id", "jobid", "job_id"]);
  const orgIdx = findHeader_(headers, ["advertiser/name", "company", "companyname"],
    h => h.includes("company") || h.includes("advertiser/name"));
  const freshIdx = findHeader_(headers, ["listedat", "listedatutc", "listed"],
    h => h.includes("listed") || h.includes("createdat"));
  const linkIdxs = getLinkColumns_(headers);

  const inMaster = new Set(getColumnValues_(masterSheet, CONFIG.COL_ID));
  const queueSheet = getQueueSheet_();
  const inQueue = new Set(getColumnValues_(queueSheet, CONFIG.COL_ID));

  const newEntries = [];
  const seen = new Set();
  const skipped = { filtered: 0, noId: 0, known: 0, repeated: 0 };

  data.slice(1).forEach(row => {
    const included = incIdx === -1 ? "" : String(row[incIdx]).trim().toLowerCase();
    if (["", "true", "yes", "1", "checked"].indexOf(included) === -1) { skipped.filtered++; return; }

    const link = pickLink_(row, linkIdxs);
    const jobId = (idIdx === -1 ? "" : String(row[idIdx]).trim()) || link;
    if (!jobId) { skipped.noId++; return; }
    if (inMaster.has(jobId)) { skipped.known++; return; }
    if (seen.has(jobId)) { skipped.repeated++; return; }
    seen.add(jobId);

    const title = String(row[titleIdx]);
    const meta = getJobMetadata(title);
    const grcResume = grcResumeIdx === -1 ? "" : row[grcResumeIdx];

    newEntries.push([
      meta.score,
      meta.priority,
      meta.family === "DEFAULT" && grcResume ? grcResume : meta.resume,
      title.split('|')[0].trim(),
      orgIdx !== -1 ? row[orgIdx] : "N/A",
      freshIdx !== -1 ? row[freshIdx] : "New",
      link,
      jobId
    ]);
  });

  Logger.log(`🔎 ${newEntries.length} new. Skipped: ${JSON.stringify(skipped)}`);
  if (skipped.noId > 0 && skipped.noId === data.length - 1 - skipped.filtered) {
    throw new Error(`No job in this feed has an ID or link. Columns: ${headers.slice(0, 20).join(", ")}`);
  }

  // Queue before master: if this stops halfway, the job is still emailed.
  appendRows_(queueSheet, newEntries.filter(entry => !inQueue.has(entry[CONFIG.COL_ID - 1])));
  appendRows_(masterSheet, newEntries);
  SpreadsheetApp.flush();
  return newEntries;
}

/** Index of the first preferred header present, else the first that passes the fallback test. */
function findHeader_(headers, preferred, fallbackTest) {
  for (const name of preferred) {
    const idx = headers.indexOf(name);
    if (idx !== -1) return idx;
  }
  return fallbackTest ? headers.findIndex(fallbackTest) : -1;
}

/** Columns that may hold the job's URL, best first: application link, then job page, then any other link. */
function getLinkColumns_(headers) {
  const preferred = ["applylink", "applyurl", "applicationurl", "applicationlink",
    "joblink", "joburl", "link", "url"];
  const known = preferred.map(name => headers.indexOf(name)).filter(idx => idx !== -1);
  const others = headers.map((h, idx) => idx).filter(idx => known.indexOf(idx) === -1 &&
    /link|url/.test(headers[idx]) &&
    !/logo|image|img|video|banner|company|advertiser|profile|social/.test(headers[idx]));
  return known.concat(others);
}

function pickLink_(row, linkIdxs) {
  const idx = linkIdxs.find(i => /^https?:\/\/\S+$/i.test(String(row[i]).trim()));
  return idx === undefined ? "" : String(row[idx]).trim();
}

function getColumnValues_(sheet, column) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, column, sheet.getLastRow() - 1, 1).getValues()
    .map(row => String(row[0]).trim())
    .filter(value => value !== "");
}

function appendRows_(sheet, rows) {
  if (rows.length === 0) return;
  ensureRows_(sheet, sheet.getLastRow() + rows.length);
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, CONFIG.COL_COUNT).setValues(rows);
}

/** Grows the tab if needed, so writes never fall outside it. */
function ensureRows_(sheet, needed) {
  const missing = needed - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
}
