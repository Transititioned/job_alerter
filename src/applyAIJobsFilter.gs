function applyAiJobsFilter() {
  const sheet = getRequiredSheet_(CONFIG.SHEET_IMPORT);
  if (sheet.getLastRow() <= 1) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const titleIdx = headers.indexOf('title');

  // Whole words only (see hasAnyKeyword), so variants need listing.
  const techKW = ['ai', 'data', 'ml', 'genai', 'intelligence', 'analytics', 'digital', 'transformation',
    'mlops', 'aiops', 'dataops', 'database', 'databricks'];
  const roleKW = [
    'lead', 'leader', 'leadership', 'manager', 'director', 'enablement', 'governance',
    'delivery', 'specialist', 'analyst', 'pmo', 'consultant', 'head of',
    'project', 'program', 'programme', 'iteration', 'scrum'
  ];
  const exclude = ['construction', 'civil', 'electrician', 'plumber', 'site manager'];

  const included = data.slice(1).map(row => {
    const title = row[titleIdx];
    const isTechRole = hasAnyKeyword(title, techKW) && hasAnyKeyword(title, roleKW);
    return (isTechRole || isTargetRole(title)) && !hasAnyKeyword(title, exclude);
  });

  setStagingColumn_(sheet, headers, 'Included', included);
  Logger.log(`✅ AI filter: kept ${included.filter(Boolean).length} of ${included.length} jobs.`);
}

/** Writes one value per data row, adding the column if the CSV didn't have it. */
function setStagingColumn_(sheet, headers, name, values) {
  let idx = headers.indexOf(name.toLowerCase());
  if (idx === -1) {
    idx = headers.length;
    headers.push(name.toLowerCase());
    sheet.getRange(1, idx + 1).setValue(name);
  }
  sheet.getRange(2, idx + 1, values.length, 1).setValues(values.map(v => [v]));
}
