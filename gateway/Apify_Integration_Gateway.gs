/**
 * Web app entry point. Without this, a deployed web app has nothing to route an HTTP
 * request to, so the website buttons would hit the deployment URL and get a blank response.
 */
function doGet(e) {
  return Apify_Integration_Gateway(e);
}

/**
 * THE GATEWAY: This function is the ONLY entry point for your website buttons.
 */
function Apify_Integration_Gateway(e) {
  // 1. Identify which button was pressed (?taskType=AI or ?taskType=PM)
  const type = (e.parameter && e.parameter.taskType) ? e.parameter.taskType : "PM";
  
  // 2. Map the type to the correct Apify Task ID
  let taskId = "";
  if (type === "AI") {
    taskId = "70Xsb847G76NMu7k9"; // The AI Task ID from your screenshot
  } else {
    taskId = "SnlGOVDyKe5JmIQzU"; // Your existing PM Task ID
  }

  console.log(`🚀 Gateway Triggered: ${type} (Task ID: ${taskId})`);

  // 3. Execute the call to Apify
  return executeApifyScrape(taskId, type);
}

/**
 * Helper to poke the Apify API
 */
function executeApifyScrape(taskId, type) {
  // Set in Apps Script: Project Settings > Script Properties. Never put the token in the code.
  const token = PropertiesService.getScriptProperties().getProperty('APIFY_TOKEN');
  if (!token) {
    return ContentService.createTextOutput('Error: the APIFY_TOKEN script property is not set.');
  }
  const url = `https://api.apify.com/v2/actor-tasks/${taskId}/runs`;

  const options = {
    'method': 'post',
    'headers': { 'Authorization': `Bearer ${token}` },
    'muteHttpExceptions': true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const code = response.getResponseCode();
    
    if (code === 201 || code === 200) {
      return ContentService.createTextOutput(`Success: ${type} scrape started.`);
    } else if (code === 401) {
      return ContentService.createTextOutput('Error: Apify rejected the token (401). Update APIFY_TOKEN.');
    } else {
      return ContentService.createTextOutput(`Error: Apify returned ${code}`);
    }
  } catch (err) {
    return ContentService.createTextOutput(`Fetch Error: ${err.message}`);
  }
}