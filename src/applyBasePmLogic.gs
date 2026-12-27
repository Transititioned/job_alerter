/**
 * PM_jobs.csv feed. Was a no-op placeholder, which left "Included" unset - runDedupeAndScore
 * then treats a missing column as "include everything", so every PM job was going out unfiltered.
 */
function applyBasePmLogic() {
  const sheet = getRequiredSheet_(CONFIG.SHEET_IMPORT);
  if (sheet.getLastRow() <= 1) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const titleIdx = headers.indexOf('title');

  // Whole words only (see hasAnyKeyword), so variants need listing.
  const pmKW = ['project manager', 'program manager', 'programme manager', 'project lead', 'program lead',
    'project director', 'program director', 'programme director', 'delivery manager', 'delivery lead',
    'implementation manager', 'implementation lead', 'pmo', 'pm'];
  const exclude = ['construction', 'civil', 'electrician', 'plumber', 'site manager', 'retail'];

  const included = data.slice(1).map(row => {
    const title = row[titleIdx];
    return (hasAnyKeyword(title, pmKW) || isTargetRole(title)) && !hasAnyKeyword(title, exclude);
  });

  setStagingColumn_(sheet, headers, 'Included', included);
  Logger.log(`✅ PM filter: kept ${included.filter(Boolean).length} of ${included.length} jobs.`);
}