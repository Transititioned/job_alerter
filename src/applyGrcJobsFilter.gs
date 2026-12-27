/**
 * GRC keyword groups: targeted search terms for GRC job matching.
 */
const GRC_KEYWORD_GROUPS = {
  AML: [
    "AML",
    "AML/CTF",
    "anti-money laundering",
    "financial crime",
    "financial crimes",
    "AUSTRAC",
    "KYC",
    "CDD",
    "EDD",
    "customer due diligence",
    "enhanced due diligence",
    "transaction monitoring",
    "suspicious matter",
    "SMR",
    "due diligence"
  ],

  CTF_MANAGER: [
    "CTF",
    "AML/CTF",
    "counter terrorism financing",
    "counter-terrorism financing",
    "terrorism financing",
    "sanctions",
    "screening",
    "watchlist",
    "financial crime manager",
    "AML CTF manager",
    "AML/CTF manager",
    "AUSTRAC"
  ],

  RISK_MANAGER: [
    "risk manager",
    "risk and compliance",
    "financial crime risk",
    "operational risk",
    "enterprise risk",
    "risk management",
    "risk framework",
    "risk management framework",
    "controls",
    "assurance",
    "governance",
    "regulatory change",
    "Line 2",
    "oversight",
    "framework"
  ],

  INVESTIGATIONS_MANAGER: [
    "investigations manager",
    "financial crime investigations",
    "financial crime operations",
    "AML investigations",
    "fraud investigations",
    "case management",
    "suspicious matter",
    "SMR",
    "fraud",
    "scams"
  ]
};

const GRC_OUT_KEYWORDS = [
  "graduate",
  "intern",
  "trainee",
  "junior",
  "assistant",
  "customer service",
  "sales",
  "account manager",
  "relationship manager",
  "WHS",
  "health and safety",
  "injury management",
  "return to work",
  "workers compensation",
  "NDIS",
  "aged care",
  "clinical",
  "construction",
  "insurance claims",
  "private investigator",
  "surveillance",
  "workplace investigations",
  "HR investigations",
  "loss prevention",
  "retail risk"
];

// Out of scope for this feed, unless the title is one of the target roles in JOB_RULES.
const GRC_OUT_UNLESS_TARGET = [
  "project manager",
  "business analyst",
  "cyber security",
  "IT risk"
];

const GRC_RESUME_BY_GROUP = {
  AML: "AML",
  CTF_MANAGER: "CTF Manager",
  RISK_MANAGER: "Risk Manager",
  INVESTIGATIONS_MANAGER: "Investigations Manager"
};

/**
 * GRC LOGIC: Scans GRC job titles and maps them to targeted resume variants.
 * GRC_Resume is only used when getJobMetadata has no specific résumé for the title.
 */
function applyGrcJobsFilter() {
  const sheet = getRequiredSheet_(CONFIG.SHEET_IMPORT);
  if (sheet.getLastRow() <= 1) return;

  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const titleIdx = headers.indexOf("title");

  const included = [];
  const resumes = [];
  data.slice(1).forEach(row => {
    const title = row[titleIdx];
    const group = getFirstMatchedGrcGroup(title);
    const isTarget = isTargetRole(title);
    const excluded = hasAnyKeyword(title, GRC_OUT_KEYWORDS) ||
      (!isTarget && hasAnyKeyword(title, GRC_OUT_UNLESS_TARGET));
    included.push(!excluded && (isTarget || group !== ""));
    resumes.push(GRC_RESUME_BY_GROUP[group] || "");
  });

  setStagingColumn_(sheet, headers, "Included", included);
  setStagingColumn_(sheet, headers, "GRC_Resume", resumes);
  Logger.log(`✅ GRC filter: kept ${included.filter(Boolean).length} of ${included.length} jobs.`);
}

function getFirstMatchedGrcGroup(text) {
  for (const groupName in GRC_KEYWORD_GROUPS) {
    if (hasAnyKeyword(text, GRC_KEYWORD_GROUPS[groupName])) {
      return groupName;
    }
  }
  return "";
}
