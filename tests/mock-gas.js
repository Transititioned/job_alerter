// Minimal in-memory stand-ins for the Google services this project uses.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 27, 4, 0, 0);

class Sheet {
  constructor(name, id) { this.name = name; this.id = id; this.rows = []; this.maxRows = 1000; }
  getName() { return this.name; }
  getSheetId() { return this.id; }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_, count) { this.maxRows += count; }
  getLastRow() {
    for (let i = this.rows.length; i > 0; i--) {
      if ((this.rows[i - 1] || []).some(v => v !== '' && v !== undefined)) return i;
    }
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => (r || []).length)); }
  clearContents() { this.rows = []; }
  autoResizeColumns() {}
  setColumnWidth() {}
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(row, col, numRows = 1, numCols = 1) {
    if (row < 1 || col < 1 || numRows < 1 || numCols < 1) throw new Error('Bad range');
    const sheet = this;
    const range = {
      getValues() {
        return Array.from({ length: numRows }, (_, r) => Array.from({ length: numCols }, (_, c) => {
          const v = (sheet.rows[row - 1 + r] || [])[col - 1 + c];
          return v === undefined ? '' : v;
        }));
      },
      setValues(values) {
        if (sheet.failWrites) throw new Error('Sheets write failed');
        if (values.length !== numRows || values.some(r => r.length !== numCols)) {
          throw new Error('The number of rows or columns does not match the range.');
        }
        if (row + numRows - 1 > sheet.maxRows) throw new Error('Range is outside the sheet.');
        values.forEach((vals, r) => {
          const target = sheet.rows[row - 1 + r] = sheet.rows[row - 1 + r] || [];
          // Sheets turns numeric-looking text into numbers.
          vals.forEach((v, c) => {
            target[col - 1 + c] = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : v;
          });
        });
        return range;
      },
      setValue(v) { return range.setValues([[v]]); },
      clearContent() { return range.setValues(Array.from({ length: numRows }, () => new Array(numCols).fill(''))); },
      setFontWeight() { return range; },
      setBackground() { return range; }
    };
    return range;
  }
}

function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (ch === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (ch !== '\r') cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

function createApp(options = {}) {
  const state = {
    files: [], emails: [], props: {}, quota: 100, mailError: null, lockBusy: false, fetches: [], http: 201, now: NOW,
    // unbound: true simulates the real bug this project shipped with - a standalone script has no
    // "active" spreadsheet on a trigger run. openByIdError lets a test check the no-fallback-left case.
    unbound: false, openByIdError: null,
  };
  let nextId = 1;
  const sheets = [];
  const addSheet = name => {
    if (sheets.some(s => s.name === name)) throw new Error('Sheet exists: ' + name);
    const sheet = new Sheet(name, nextId++);
    sheets.push(sheet);
    return sheet;
  };
  addSheet('AI_JOBS');
  addSheet('Jobs_MASTER').rows = [['Score', 'Priority', 'Suggested_Resume', 'Title', 'Company', 'Listed', 'Link', 'Job_ID']];

  const spreadsheet = {
    getId: () => 'TEST',
    getSheetByName: name => sheets.find(s => s.name === name) || null,
    getSheets: () => sheets.slice(),
    insertSheet: name => {
      if (state.reportError && name.startsWith('Batch_')) throw new Error('Report failed');
      return addSheet(name);
    },
    deleteSheet: sheet => sheets.splice(sheets.indexOf(sheet), 1),
    getUrl: () => 'https://docs.google.com/spreadsheets/d/TEST/edit'
  };
  const iterate = list => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  const live = () => state.files.filter(f => !f.trashed);

  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }

  const context = vm.createContext({
    Date: FakeDate,
    console: { log() {}, error() {} },
    Logger: { log() {} },
    SpreadsheetApp: {
      // A standalone script (this project) has no bound UI, so getActiveSpreadsheet()/getActive()
      // return null on every trigger run. `unbound` lets a test reproduce that for real.
      getActiveSpreadsheet: () => (state.unbound ? null : spreadsheet),
      getActive: () => (state.unbound ? null : spreadsheet),
      openById: id => {
        if (state.openByIdError) throw new Error(state.openByIdError);
        if (!id) throw new Error('openById called with no id');
        return spreadsheet;
      },
      setActiveSpreadsheet() {},
      flush() {}
    },
    DriveApp: {
      searchFiles: query => iterate(live().filter(f => f.name === /title = '([^']+)'/.exec(query)[1])),
      getFoldersByName: () => iterate([{ getFiles: () => iterate(live()) }])
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => (key in state.props ? state.props[key] : null),
        setProperty: (key, value) => { state.props[key] = String(value); }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => !state.lockBusy, releaseLock() {} }) },
    MailApp: {
      getRemainingDailyQuota: () => state.quota,
      sendEmail: message => {
        if (state.mailError) throw new Error(state.mailError);
        state.emails.push(message);
      }
    },
    Utilities: { parseCsv, formatDate: date => 'T' + date.getTime() + '_' + nextId },
    Session: { getScriptTimeZone: () => 'Australia/Sydney' },
    ContentService: { createTextOutput: text => text },
    UrlFetchApp: {
      fetch: (url, opts) => { state.fetches.push({ url, opts }); return { getResponseCode: () => state.http }; }
    }
  });

  // Defaults to both projects (src = the pipeline, gateway = the web-app button) sharing one
  // sandbox, since real GAS projects share one global scope across all their files too.
  const dirs = [].concat(options.src || process.env.JOB_ALERTER_SRC ||
    [path.join(__dirname, '..', 'src'), path.join(__dirname, '..', 'gateway')]);
  for (const dir of dirs) {
    fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().forEach(f => {
      vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), context, { filename: `${path.basename(dir)}/${f}` });
    });
  }

  return {
    state,
    run: (expression) => vm.runInContext(expression, context),
    sheet: name => spreadsheet.getSheetByName(name),
    sheets,
    jobs: name => (spreadsheet.getSheetByName(name) || { rows: [] }).rows.slice(1).filter(r => r && r.some(v => v !== '')),
    addFile(name, csv, hoursOld = 1) {
      const file = {
        name, csv, trashed: false, updated: state.now - hoursOld * HOUR,
        getName: () => name,
        getLastUpdated: () => new Date(file.updated),
        getBlob: () => ({ getDataAsString: () => file.csv }),
        setTrashed(v) { if (file.trashError) throw new Error('No permission'); file.trashed = v; }
      };
      state.files.push(file);
      return file;
    }
  };
}

module.exports = { createApp, HOUR };
