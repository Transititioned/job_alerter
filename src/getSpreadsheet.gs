/**
 * The one true workbook, independent of trigger context.
 *
 * This script is standalone, not bound to the sheet, so SpreadsheetApp.getActiveSpreadsheet()
 * returns null on every time-trigger run (and on most manual runs from the script editor) -
 * that was the actual cause of the recurring "failure": every scheduled run threw on the very
 * first sheet access. Opening the workbook by its fixed ID makes every run deterministic.
 *
 * CONFIG.SPREADSHEET_ID is the known-good ID. The script property MASTER_SPREADSHEET_ID
 * overrides it without a code change (e.g. to point a copy of this script at a test workbook).
 */
function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('MASTER_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (id) return SpreadsheetApp.openById(id);

  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  throw new Error('No spreadsheet to use: CONFIG.SPREADSHEET_ID is empty, no MASTER_SPREADSHEET_ID ' +
    'script property is set, and this run has no active spreadsheet.');
}