function nuclearResetMaster() {
  const ss = getSpreadsheet_();
  let masterSheet = ss.getSheetByName(CONFIG.SHEET_MASTER);
  
  if (masterSheet) {
    // 1. Completely wipe the slate
    masterSheet.clear(); 
    masterSheet.clearFormats();

    // 2. Add extra rows so we have space to freeze the header
    if (masterSheet.getMaxRows() < 10) {
      masterSheet.insertRowsAfter(1, 10);
    }
    
    // 3. Reset Headers
    masterSheet.getRange(1, 1, 1, CONFIG.MASTER_HEADERS.length).setValues([CONFIG.MASTER_HEADERS]);
    
    // 4. Now we can freeze safely
    masterSheet.setFrozenRows(1);
    
    SpreadsheetApp.flush();
    Logger.log("✅ Master Sheet cache cleared. Ready for fresh import.");
  }
}