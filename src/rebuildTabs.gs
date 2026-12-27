function forceRebuildTabs() {
  const ss = getSpreadsheet_();
  const requiredSheets = [CONFIG.SHEET_IMPORT, CONFIG.SHEET_MASTER];

  requiredSheets.forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      ss.insertSheet(name);
      Logger.log(`✅ Created missing sheet: ${name}`);
    } else {
      Logger.log(`ℹ️ Sheet ${name} already exists.`);
    }
  });

  // Was writing a different, 6-column legacy header here, which would have desynced this
  // sheet from the 8-column CONFIG.MASTER_HEADERS layout every other function assumes.
  const master = ss.getSheetByName(CONFIG.SHEET_MASTER);
  if (master.getLastRow() === 0) {
    master.getRange(1, 1, 1, CONFIG.MASTER_HEADERS.length).setValues([CONFIG.MASTER_HEADERS]);
    master.getRange(1, 1, 1, CONFIG.MASTER_HEADERS.length).setFontWeight("bold").setBackground("#f3f3f3");
  }
}