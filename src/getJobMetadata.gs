/**
 * Title -> résumé, score and priority. First matching rule wins, so order matters.
 *
 *   any:    at least one of these keywords
 *   all:    at least one keyword from EACH list
 *   not:    none of these
 *   target: a role family Kev wants even when a feed filter would normally drop it
 *
 * Only use résumé names that already exist in Drive.
 */
const JOB_RULES = [
  {
    family: "AI",
    any: ["ai", "genai", "artificial intelligence", "machine learning", "agentic", "digital transformation"],
    score: 80, priority: 1, resume: "AI_HoD_Transform_Resume"
  },
  {
    family: "AUDIT", target: true,
    any: ["audit", "auditor", "auditing", "tech risk", "itgc"],
    score: 95, priority: 1, resume: "Kevin Edwards Resume(internal audit).docx"
  },
  {
    family: "RISK", target: true,
    any: ["risk", "cps230", "cps 230", "cps234", "cps 234", "compliance"],
    score: 90, priority: 1, resume: "Kevin Edwards - Resume (Risk Mgr).docx"
  },
  {
    family: "GRC", target: true,
    any: ["servicenow", "grc", "framework"],
    score: 85, priority: 2, resume: "Kevin Edwards - Resume(GPM RC tool).docx"
  },
  {
    family: "CYBER", target: true,
    any: ["cyber", "cybersecurity", "information security", "infosec"],
    score: 80, priority: 2, resume: "Kevin Edwards - Resume(GPM RC tool).docx"
  },
  {
    // Before RELEASE, so "ERP Implementation Project Manager" is treated as a PM role.
    family: "ERP_PM", target: true,
    all: [
      ["erp", "pronto", "sap", "d365", "dynamics 365", "netsuite", "oracle"],
      ["project manager", "program manager", "programme manager", "project lead", "program lead",
       "project director", "program director", "programme director", "delivery manager", "delivery lead",
       "implementation manager", "implementation lead", "pm"]
    ],
    score: 80, priority: 1, resume: "Base_Resume_PM.docx"
  },
  {
    family: "RELEASE_TECHNICAL",
    all: [
      ["release", "cutover", "environment", "deployment", "change control", "implementation"],
      ["technical", "infrastructure", "environment"]
    ],
    score: 80, priority: 2, resume: "Kevin Edwards - Resume (RM + Environments).docx"
  },
  {
    family: "RELEASE",
    any: ["release", "cutover", "deployment", "change control", "implementation"],
    score: 75, priority: 2, resume: "Kevin Edwards - Resume (change and release).docx"
  },
  {
    family: "CHANGE", target: true,
    any: ["change manager", "change management", "change lead", "change analyst", "change specialist",
          "change consultant", "change director", "organisational change", "change and adoption"],
    not: ["climate"],
    score: 75, priority: 2, resume: "Kevin Edwards - Resume (change and release).docx"
  },
  {
    family: "TECH_BUSINESS_PARTNER", target: true,
    all: [["business partner"], ["technology", "tech", "it", "ict", "digital", "data", "systems"]],
    not: ["hr", "people", "finance", "talent"],
    score: 70, priority: 2, resume: "Base_Resume_PM.docx"
  },
  {
    family: "SENIOR_BA", target: true,
    all: [["business analyst", "business systems analyst", "ba"], ["senior", "snr", "sr", "lead", "principal"]],
    score: 70, priority: 2, resume: "Base_Resume_PM.docx"
  },
  {
    // Seniority words alone say little, so any specialist rule above takes precedence.
    family: "LEADERSHIP",
    any: ["strategy", "hod", "director"],
    score: 80, priority: 1, resume: "AI_HoD_Transform_Resume"
  }
];

const DEFAULT_JOB_RULE = { family: "DEFAULT", score: 20, priority: 3, resume: "Base_Resume_PM.docx" };

function getJobMetadata(title) {
  const rule = JOB_RULES.find(r => matchesJobRule_(title, r)) || DEFAULT_JOB_RULE;
  return { score: rule.score, resume: rule.resume, priority: rule.priority, family: rule.family };
}

/** True for the role families Kev is targeting, unless the title is junior, sales, clinical etc. */
function isTargetRole(title) {
  return JOB_RULES.some(r => r.target && matchesJobRule_(title, r)) &&
    !hasAnyKeyword(title, GRC_OUT_KEYWORDS);
}

function matchesJobRule_(title, rule) {
  if (rule.not && hasAnyKeyword(title, rule.not)) return false;
  if (rule.all) return rule.all.every(list => hasAnyKeyword(title, list));
  return hasAnyKeyword(title, rule.any);
}

/**
 * Whole-word match: "ai" matches "AI Lead" and "AI/ML" but not "Retail".
 * Allows a plural "s", and treats spaces and hyphens alike.
 */
function hasAnyKeyword(text, keywords) {
  const cleanText = String(text || "").toLowerCase();
  return keywords.some(keyword => {
    const pattern = String(keyword).toLowerCase()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/[\s-]+/g, "[\\s-]+");
    return new RegExp("(^|[^a-z0-9])" + pattern + "s?($|[^a-z0-9])").test(cleanText);
  });
}
