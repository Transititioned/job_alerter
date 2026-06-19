@echo off
:: Create the directory structure
mkdir src
cd src

:: Create all the .gs files
echo // mainControl.gs > mainControl.gs
echo // activateSpreadsheet.gs > activateSpreadsheet.gs
echo // importCSVs.gs > importCSVs.gs
echo // applyAIJobsFilter.gs > applyAIJobsFilter.gs
echo // deduplicateRows.gs > deduplicateRows.gs
echo // processFreshness.gs > processFreshness.gs
echo // createReportAndGetLink.gs > createReportAndGetLink.gs
echo // notifyForNewJobs.gs > notifyForNewJobs.gs
echo // sendEmailAlert.gs > sendEmailAlert.gs
echo // rebuildTabs.gs > rebuildTabs.gs
echo // getJobMetadata.gs > getJobMetadata.gs
echo // config.gs > config.gs
echo // NuclearRe-set_Jobs_MASTER_sheet.gs > NuclearRe-set_Jobs_MASTER_sheet.gs
echo // report_Janitor.gs > report_Janitor.gs
echo // applyGrcJobsFilter.gs > applyGrcJobsFilter.gs
echo // Backup Copy of mainControl.gs > "Backup Copy of mainControl.gs"
echo // newFileWatcher.gs > newFileWatcher.gs
echo // applyBasePmLogic.gs > applyBasePmLogic.gs
echo // trapApifyPM_scrape_call_DEBUG.gs > trapApifyPM_scrape_call_DEBUG.gs
echo // Apify_Integration_Gateway.gs > Apify_Integration_Gateway.gs
echo // UTILITY_reset_jobs_MASTER.gs > UTILITY_reset_jobs_MASTER.gs

echo Project folders and files created successfully in the 'src' directory!
pause