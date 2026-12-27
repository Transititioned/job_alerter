const ALERT_RECIPIENT = "autumnscribe@gmail.com";

// THE DESPATCHER - SENDS EMAIL ALERTS TO MY GMAIL AKA WILL SHOW ON MY PHONE
function dispatchMessage(reportLink, count, jobs) {
  MailApp.sendEmail({
    to: ALERT_RECIPIENT,
    subject: `🚨 ${count} New AI/Data Job Matches`,
    body: `Job Alert Report Generated:\n\n` +
          `New Matches: ${count}\n` +
          `View Full Report: ${reportLink}\n\n` +
          jobs.map(formatJobForEmail_).join("\n\n") +
          `\n\nThis is an automated 30-minute sync.`
  });

  Logger.log(`✅ Message Dispatched to ${ALERT_RECIPIENT}`);
}

/** Fixed labels, one per line: a scheduled ChatGPT task reads these emails, so don't rename them. */
function formatJobForEmail_(job, index) {
  const oneLine = value => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  return [
    `Job ${index + 1}`,
    `Title: ${oneLine(job[3])}`,
    `Company: ${oneLine(job[4]) || "Not supplied"}`,
    `Suggested résumé: ${oneLine(job[2])}`,
    `Priority: ${oneLine(job[1])} (score ${oneLine(job[0])})`,
    `Apply: ${oneLine(job[6]) || "No link in feed"}`
  ].join("\n");
}

/** Sends a warning unless the same one (same key and value) has already gone out. */
function sendWarningOnce_(key, value, subject, body) {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(key) === value) return;
  try {
    MailApp.sendEmail({ to: ALERT_RECIPIENT, subject: subject, body: body });
    properties.setProperty(key, value);
  } catch (e) {
    Logger.log(`❌ Could not send warning "${subject}": ${e.message}`);
  }
}
