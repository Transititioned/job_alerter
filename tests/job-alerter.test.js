// Run with: node tests/job-alerter.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, HOUR } = require('./mock-gas');

const HEAD = 'id,title,advertiser/name,listedAt,isLinkOut,companyLogoUrl,jobLink,applyLink';
const row = (id, title) =>
  `${id},"${title}",Acme,2026-12-26,true,https://img.test/x.png,https://jobs.test/${id},https://jobs.test/${id}/apply`;
const csv = (...rows) => [HEAD, ...rows].join('\n');
const ids = (app, tab) => app.jobs(tab).map(r => String(r[7]));
const meta = title => createApp().run(`getJobMetadata(${JSON.stringify(title)})`);

// --- Matching ---------------------------------------------------------------

test('"ai" does not match inside other words', () => {
  for (const title of ['Retail Operations Manager', 'Maintenance Project Manager', 'Campaign Manager', 'Training Lead']) {
    assert.equal(meta(title).resume, 'Base_Resume_PM.docx', title);
    assert.equal(meta(title).priority, 3, title);
  }
  for (const title of ['AI Lead', 'Head of AI/ML', 'AI-Enabled Delivery Manager', 'Program Manager (AI)', 'GenAI Product Lead']) {
    assert.equal(meta(title).resume, 'AI_HoD_Transform_Resume', title);
  }
});

test('target roles are recognised and routed to existing résumés', () => {
  const cases = {
    'ERP Project Manager': ['ERP_PM', 'Base_Resume_PM.docx'],
    'Senior Project Manager - SAP S/4HANA': ['ERP_PM', 'Base_Resume_PM.docx'],
    'ERP Implementation Project Manager': ['ERP_PM', 'Base_Resume_PM.docx'],
    'Senior Business Analyst': ['SENIOR_BA', 'Base_Resume_PM.docx'],
    'Lead Business Analyst': ['SENIOR_BA', 'Base_Resume_PM.docx'],
    'Technology Business Partner': ['TECH_BUSINESS_PARTNER', 'Base_Resume_PM.docx'],
    'IT Business Partner': ['TECH_BUSINESS_PARTNER', 'Base_Resume_PM.docx'],
    'AI Transformation Lead': ['AI', 'AI_HoD_Transform_Resume'],
    'Cyber Security Manager': ['CYBER', 'Kevin Edwards - Resume(GPM RC tool).docx'],
    'GRC Manager': ['GRC', 'Kevin Edwards - Resume(GPM RC tool).docx'],
    'Cyber Risk Manager': ['RISK', 'Kevin Edwards - Resume (Risk Mgr).docx'],
    'Organisational Change Manager': ['CHANGE', 'Kevin Edwards - Resume (change and release).docx']
  };
  for (const [title, [family, resume]] of Object.entries(cases)) {
    assert.deepEqual([meta(title).family, meta(title).resume], [family, resume], title);
    assert.ok(meta(title).priority < 3, title);
  }
});

test('lookalike titles are not treated as target roles', () => {
  for (const title of ['HR Business Partner', 'Climate Change Manager', 'Business Analyst', 'ERP Support Officer', 'Environmental Manager']) {
    assert.equal(meta(title).family, 'DEFAULT', title);
  }
});

test('existing résumé mappings still hold', () => {
  const cases = {
    'Internal Audit Manager': 'Kevin Edwards Resume(internal audit).docx',
    'Senior IT Auditor': 'Kevin Edwards Resume(internal audit).docx',
    'Tech Risk Lead': 'Kevin Edwards Resume(internal audit).docx',
    'Operational Risk Manager': 'Kevin Edwards - Resume (Risk Mgr).docx',
    'CPS230 Program Lead': 'Kevin Edwards - Resume (Risk Mgr).docx',
    'ServiceNow Platform Owner': 'Kevin Edwards - Resume(GPM RC tool).docx',
    'Technical Release Manager': 'Kevin Edwards - Resume (RM + Environments).docx',
    'Test Environments Manager': 'Kevin Edwards - Resume (RM + Environments).docx',
    'Release Manager': 'Kevin Edwards - Resume (change and release).docx',
    'Digital Transformation Manager': 'AI_HoD_Transform_Resume',
    'Director of Strategy': 'AI_HoD_Transform_Resume',
    'Project Manager': 'Base_Resume_PM.docx'
  };
  for (const [title, resume] of Object.entries(cases)) assert.equal(meta(title).resume, resume, title);
});

test('no résumé name is used that was not already in the project', () => {
  const allowed = ['AI_HoD_Transform_Resume', 'Base_Resume_PM.docx', 'Kevin Edwards Resume(internal audit).docx',
    'Kevin Edwards - Resume (Risk Mgr).docx', 'Kevin Edwards - Resume(GPM RC tool).docx',
    'Kevin Edwards - Resume (RM + Environments).docx', 'Kevin Edwards - Resume (change and release).docx'];
  createApp().run('JOB_RULES.concat(DEFAULT_JOB_RULE).map(r => r.resume)').forEach(r => assert.ok(allowed.includes(r), r));
});

// --- Feed filters -----------------------------------------------------------

test('AI feed keeps AI and target roles, drops the rest', () => {
  const app = createApp();
  app.addFile('AI_jobs.csv', csv(row(1, 'AI Program Manager'), row(2, 'Retail Store Manager'),
    row(3, 'Senior Business Analyst'), row(4, 'ERP Project Manager'), row(5, 'Data Centre Construction Manager')));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1', '3', '4']);
});

test('GRC feed filters even though the CSV has no Included column', () => {
  const app = createApp();
  app.addFile('GRC_jobs.csv', csv(row(1, 'AML Manager'), row(2, 'Internal Audit Manager'), row(3, 'Cyber Security Manager'),
    row(4, 'Graduate Risk Analyst'), row(5, 'Truck Driver'), row(6, 'Compliance Manager'), row(7, 'AML Project Manager')));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1', '2', '3', '6']);
  const resumes = app.jobs('Jobs_MASTER').map(r => r[2]);
  assert.equal(resumes[0], 'AML');
  assert.equal(resumes[1], 'Kevin Edwards Resume(internal audit).docx');
});

test('the PM feed filter now actually filters (it used to be a no-op placeholder that let everything through)', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager'), row(2, 'Retail Store Manager'), row(3, 'Civil Construction Manager')));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1']);
});

// --- Stale and malformed CSVs -----------------------------------------------

test('a missing or already processed CSV never reuses the previous feed rows', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.run('mainControl_TEST()');
  app.sheet('Jobs_MASTER').rows.length = 1; // even if the master is reset
  app.run('mainControl_TEST()');
  assert.equal(app.jobs('Jobs_MASTER').length, 0);
  assert.equal(app.state.emails.length, 1);
});

test('two scrapes between runs are both processed, then the older file is binned', () => {
  const app = createApp();
  const older = app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')), 5);
  const newer = app.addFile('PM_jobs.csv', csv(row(2, 'Project Manager')), 1);
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1', '2']);
  assert.deepEqual([older.trashed, newer.trashed], [true, false]);
});

test('a CSV past the age limit is not imported, and one warning is sent', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')), 24 * 10);
  app.run('mainControl_TEST()');
  app.run('mainControl_TEST()');
  assert.equal(app.jobs('Jobs_MASTER').length, 0);
  assert.equal(app.state.emails.length, 1);
  assert.match(app.state.emails[0].subject, /PM_jobs\.csv has stopped arriving/);
});

test('the watcher warns when deliveries stop, even with no new files', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.run('newFileWatcher()');
  app.state.now += 80 * HOUR;
  app.run('newFileWatcher()');
  app.run('newFileWatcher()');
  assert.equal(app.state.emails.filter(e => /stopped arriving/.test(e.subject)).length, 1);
});

test('BOM, short rows and empty files are handled', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', '﻿' + csv(row(1, 'Project Manager'), '2,Delivery Manager'));
  app.addFile('AI_jobs.csv', '');
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1', '2']);
});

test('one malformed feed does not block the others, is reported, and is retried', () => {
  const app = createApp();
  const bad = app.addFile('AI_jobs.csv', 'error\nblocked');
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  assert.throws(() => app.run('mainControl_TEST()'), /AI_jobs\.csv/);
  assert.equal(app.state.emails.length, 1);
  bad.csv = csv(row(9, 'AI Lead'));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1', '9']);
});

test('a file that cannot be binned does not fail the run', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')), 5).trashError = true;
  app.addFile('PM_jobs.csv', csv(row(2, 'Project Manager')), 1);
  app.run('mainControl_TEST()');
  assert.equal(app.jobs('Jobs_MASTER').length, 2);
});

// --- Duplicates -------------------------------------------------------------

test('duplicates are removed within a CSV, across feeds and against the master', () => {
  const app = createApp();
  app.sheet('Jobs_MASTER').rows.push([20, 3, 'x', 'Old', 'Acme', '', '', 50]);
  app.addFile('AI_jobs.csv', csv(row(1, 'AI Lead'), row(1, 'AI Lead'), row(50, 'AI Manager')));
  app.addFile('PM_jobs.csv', csv(row(1, 'AI Lead'), row(2, 'Project Manager')));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['50', '1', '2']);
  assert.match(app.state.emails[0].subject, /2 New/);
});

test('jobs without an ID fall back to their link; a feed with neither fails loudly', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', 'title,url\nProject Manager,https://jobs.test/a\nProject Manager,https://jobs.test/a');
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['https://jobs.test/a']);

  const app2 = createApp();
  app2.addFile('PM_jobs.csv', 'title,company\nProject Manager,Acme');
  assert.throws(() => app2.run('mainControl_TEST()'), /ID or link/);
});

test('the master keeps growing past the size of the tab', () => {
  const app = createApp();
  app.sheet('Jobs_MASTER').maxRows = 2;
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager'), row(2, 'Project Manager'), row(3, 'Project Manager')));
  app.run('mainControl_TEST()');
  assert.equal(app.jobs('Jobs_MASTER').length, 3);
});

// --- Notifications ----------------------------------------------------------

test('a failed email is retried on the next run without duplicating the jobs', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.state.mailError = 'Service unavailable';
  assert.throws(() => app.run('newFileWatcher()'), /Service unavailable/);
  assert.deepEqual(ids(app, 'Alert_Queue'), ['1']);

  app.state.mailError = null;
  app.run('newFileWatcher()');
  app.run('newFileWatcher()');
  assert.equal(app.state.emails.length, 1);
  assert.match(app.state.emails[0].body, /jobs\.test\/1\/apply/);
  assert.equal(app.jobs('Alert_Queue').length, 0);
  assert.equal(app.jobs('Jobs_MASTER').length, 1);
});

test('an exhausted email quota keeps jobs queued', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.state.quota = 0;
  assert.throws(() => app.run('mainControl_TEST()'), /quota/);
  assert.equal(app.jobs('Alert_Queue').length, 1);
});

test('a stop between queueing and saving neither loses nor repeats a job', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.state.quota = 0;
  app.sheet('Jobs_MASTER').failWrites = true;
  assert.throws(() => app.run('mainControl_TEST()'));
  app.sheet('Jobs_MASTER').failWrites = false;
  app.state.quota = 100;
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1']);
  assert.match(app.state.emails[0].subject, /1 New/);
});

test('jobs are still emailed when the report tab cannot be created', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.state.reportError = true;
  app.run('mainControl_TEST()');
  assert.match(app.state.emails[0].body, /Title: Project Manager/);
});

test('the email carries every field, best job first, plus the report link', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager'), row(2, 'AI Program Lead')));
  app.run('mainControl_TEST()');
  const { subject, body } = app.state.emails[0];
  assert.equal(subject, '🚨 2 New AI/Data Job Matches');
  assert.match(body, /View Full Report: https:\/\/docs\.google\.com\/spreadsheets\/d\/TEST\/edit#gid=\d+/);
  assert.ok(body.includes([
    'Job 1', 'Title: AI Program Lead', 'Company: Acme', 'Suggested résumé: AI_HoD_Transform_Resume',
    'Priority: 1 (score 80)', 'Apply: https://jobs.test/2/apply'
  ].join('\n')), body);
  assert.ok(body.indexOf('AI Program Lead') < body.indexOf('Title: Project Manager'));
});

test('large batches are split and all jobs are sent', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(...Array.from({ length: 120 }, (_, i) => row(i + 1, 'Project Manager'))));
  app.run('mainControl_TEST()');
  assert.equal(app.state.emails.length, 3);
  const sent = new Set(app.state.emails.flatMap(e => e.body.match(/Apply: \S+/g)));
  assert.equal(sent.size, 120);
  assert.equal(app.jobs('Alert_Queue').length, 0);
});

test('an overlapping run backs off and the watcher tries again later', () => {
  const app = createApp();
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.state.lockBusy = true;
  app.run('newFileWatcher()');
  assert.equal(app.state.emails.length, 0);
  app.state.lockBusy = false;
  app.run('newFileWatcher()');
  assert.equal(app.state.emails.length, 1);
});

// --- Spreadsheet binding: the actual root cause of the recurring failure ----

test('the pipeline still works when the script is unbound on a trigger run (the real recurring-failure bug)', () => {
  const app = createApp();
  app.state.unbound = true; // SpreadsheetApp.getActiveSpreadsheet()/getActive() both return null, as on a real trigger run
  app.addFile('PM_jobs.csv', csv(row(1, 'Project Manager')));
  app.run('mainControl_TEST()');
  assert.deepEqual(ids(app, 'Jobs_MASTER'), ['1']);
});

test('getSpreadsheet_ throws a clear error instead of failing silently when nothing resolves', () => {
  const app = createApp();
  app.state.unbound = true;
  app.run('CONFIG.SPREADSHEET_ID = "";'); // simulate the ID being cleared with no script-property override set
  assert.throws(() => app.run('getSpreadsheet_()'), /No spreadsheet/);
});

test('forceRebuildTabs writes the same 8-column header as everywhere else (was a mismatched 6-column legacy header)', () => {
  const app = createApp();
  app.sheet('Jobs_MASTER').rows = [];
  app.run('forceRebuildTabs()');
  const header = app.sheet('Jobs_MASTER').getRange(1, 1, 1, 8).getValues()[0];
  assert.deepEqual(header, ['Score', 'Priority', 'Suggested_Resume', 'Title', 'Company', 'Listed', 'Link', 'Job_ID']);
});

// --- Gateway and safety -----------------------------------------------------

test('the Apify token comes from script properties and stays out of the URL', () => {
  const app = createApp();
  const call = 'Apify_Integration_Gateway({ parameter: { taskType: "AI" } })';
  assert.match(app.run(call), /APIFY_TOKEN script property is not set/);
  assert.equal(app.state.fetches.length, 0);
  app.state.props.APIFY_TOKEN = 'dummy';
  assert.match(app.run(call), /Success/);
  assert.ok(!app.state.fetches[0].url.includes('dummy'));
  assert.equal(app.state.fetches[0].opts.headers.Authorization, 'Bearer dummy');
  app.state.http = 401;
  assert.match(app.run(call), /rejected the token/);
});

test('doGet routes a web-app request to the gateway', () => {
  const app = createApp();
  app.state.props.APIFY_TOKEN = 'dummy';
  const result = app.run('doGet({ parameter: { taskType: "PM" } })');
  assert.match(result, /Success/);
});

test('no Apify token in the source, and no Google service that needs new permissions', () => {
  const dirs = [path.join(__dirname, '..', 'src'), path.join(__dirname, '..', 'gateway')];
  const used = new Set();
  for (const dir of dirs) {
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.gs'))) {
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.doesNotMatch(text, /apify_api_\w{20,}/, file);
      for (const m of text.matchAll(/\b(\w+(?:App|Service)|Session|Utilities)\./g)) used.add(m[1]);
    }
  }
  // LockService, PropertiesService, Session.getScriptTimeZone and Utilities need no permission.
  const allowed = ['SpreadsheetApp', 'DriveApp', 'MailApp', 'UrlFetchApp', 'ContentService',
    'PropertiesService', 'LockService', 'Session', 'Utilities'];
  assert.deepEqual([...used].filter(s => !allowed.includes(s)), []);
});
