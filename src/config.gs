const CONFIG = {
  // DRIVE & FILES
  SOURCE_FILE_NAME: 'AI_jobs.csv', // The file Apify pushes
  UPLOAD_FOLDER: 'Apify Uploads',

  // One entry per Apify feed. `type` picks the filter in mainControl.
  JOB_FILES: [
    { name: 'AI_jobs.csv', type: 'AI' },
    { name: 'PM_jobs.csv', type: 'PM' },
    { name: 'GRC_jobs.csv', type: 'GRC' }
  ],

  // Warn by email when a feed's newest CSV is older than this (delivery has probably failed).
  FEED_WARNING_HOURS: 72,
  // Never import an unprocessed CSV older than this.
  MAX_CSV_AGE_HOURS: 168,

  // SHEET TABS
  SHEET_IMPORT: 'AI_JOBS',   // Where raw CSV lands
  SHEET_MASTER: 'Jobs_MASTER', // Your permanent database
  SHEET_QUEUE: 'Alert_Queue',  // Jobs saved but not yet emailed. Created on first use.

  // NOTIFICATIONS
  JOBS_PER_EMAIL: 50,
  REPORT_TABS_TO_KEEP: 10, // Links in older emails stop working once their tab is removed

  // COLUMN MAPPING (Based on your master sheet structure)
  // [Score, Priority, Resume, Title, Company, Listed, Link, Job_ID]
  COL_COUNT: 8,
  COL_ID: 8,     // Column H (Unique Job ID)
  COL_TITLE: 4,  // Column D
  COL_COMPANY: 5 // Column E
};
