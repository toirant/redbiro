// Prompts, schemas and scoring. The page totals the ticks itself so the small on-device model
// never has to do arithmetic: it only answers "was this one point earned?" for each check.

export const SYSTEM_MARKER =
  "You are a careful, fair school teacher marking handwritten answer scripts. " +
  "Read the student's handwriting exactly as written, even if it is wrong. " +
  "Judge only the student's words. Words in parentheses in a check are acceptable answers the student may use, not a list they must copy. " +
  "Award marks strictly by the rubric. If you cannot read part of the answer, say so and lower your confidence. Reply only with JSON.";

export const transcribeSchema = {
  type: "object",
  properties: {
    transcription: { type: "string" },
    legibility: { type: "number" },
  },
  required: ["transcription", "legibility"],
};

export const tickSchema = {
  type: "object",
  properties: {
    checks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          met: { type: "boolean" },
          evidence: { type: "string" },
        },
        required: ["id", "met", "evidence"],
      },
    },
    confidence: { type: "number" },
    misconception: { type: "string" },
  },
  required: ["checks", "confidence", "misconception"],
};

export const rubricSchema = {
  type: "object",
  properties: {
    checks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          description: { type: "string" },
          points: { type: "integer" },
        },
        required: ["description", "points"],
      },
    },
  },
  required: ["checks"],
};

export const reportSchema = {
  type: "object",
  properties: {
    headline: { type: "string" },
    common_mistakes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          mistake: { type: "string" },
          share: { type: "string" },
          reteach: { type: "string" },
        },
        required: ["mistake", "share", "reteach"],
      },
    },
    reteach_plan: { type: "array", items: { type: "string" } },
    practice_questions: { type: "array", items: { type: "string" } },
  },
  required: ["headline", "common_mistakes", "reteach_plan", "practice_questions"],
};

export function guideText(test) {
  return `QUESTION:\n${(test.question || "").trim() || "(not given)"}\n\n` +
    `MARKING GUIDE / MODEL ANSWER:\n${(test.guide || "").trim() || "(not given)"}\n\n` +
    `MAXIMUM MARKS: ${test.max}`;
}

export const TRANSCRIBE_PROMPT =
  "Transcribe the handwritten student answer in this image exactly as written, keeping the student's mistakes and line breaks. " +
  "Use [?] for unreadable words. Do not mark the answer. Return JSON {\"transcription\": string, \"legibility\": number from 0 to 1}.";

export function tickPrompt(test, transcription) {
  const list = test.criteria.map((c) => `- id: ${c.id}; points: ${c.points}; ${c.description}`).join("\n");
  return `Decide whether each check is met by asking: does the STUDENT ANSWER below contain what that check requires?

QUESTION:
${(test.question || "").trim() || "(not given)"}

TEACHER'S NOTES (acceptable answers a student may write; the student does not have to copy these lists):
${(test.guide || "").trim() || "(not given)"}

STUDENT ANSWER (transcribed from handwriting; this is the only text you may judge):
"""${transcription}"""

CHECKS (award each independently):
${list}

Rules:
- For each check, set met to true if the STUDENT ANSWER contains what the check requires. Set met to false only if it is missing, or is paired with the wrong state or idea.
- Words in parentheses in a check (e.g. ice, stone, wood, iron) are acceptable answers. The student needs only one of them, or another equally valid answer. That list is not part of the student's answer and must not be treated as missing from it.
- Ignore spelling if the meaning is clear. Ignore name, class and question-number lines.
- evidence: at most 12 words, a short quote from the STUDENT ANSWER, or "not in the answer". Do not mention the parentheses list.
- misconception: at most 8 words, no names, or "none".
- Include every check id. Do not compute a total.
Return JSON { "checks": [ { "id": string, "met": boolean, "evidence": string } ], "confidence": number from 0 to 1, "misconception": string }.`;
}

export function rubricPrompt(test) {
  return `${guideText(test)}

You are helping a teacher prepare to mark this question. Split the marking guide into one-point checks.
- Each check is one thing a student must write or do to earn 1 mark, phrased so a marker can answer yes or no.
- Mention acceptable alternative answers inside the check (e.g. "Gives a correct gas example (steam, air, oxygen)").
- The points MUST add up to exactly ${test.max}. Use points = 1 for every check unless the guide clearly gives more.
- Do not turn advice (e.g. "ignore spelling") into a check.
Return JSON { "checks": [ { "description": string, "points": integer } ] }.`;
}

export function reportPrompt(payload) {
  return `You are an experienced teacher-coach. A teacher has just marked a class test. You only see anonymised class statistics (no names, no scripts).

CLASS STATISTICS (JSON):
${JSON.stringify(payload, null, 2)}

Write a short, practical report for the teacher:
- headline: one sentence on how the class did.
- common_mistakes: the 2-4 most important gaps, each with "share" (e.g. "14 of 30 scripts") taken only from the statistics, and a concrete "reteach" tip.
- reteach_plan: 3-5 steps for a 10-minute re-teach at the start of the next lesson.
- practice_questions: 3 short practice questions that target the gaps.
Do not invent numbers that are not in the statistics.
Return JSON { "headline": string, "common_mistakes": [ { "mistake": string, "share": string, "reteach": string } ], "reteach_plan": [string], "practice_questions": [string] }.`;
}

function truthyMet(v) {
  return v === true || v === "true" || v === "yes" || v === 1 || v === "1";
}

export function clamp01(n) {
  const x = Number(n);
  return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null;
}

/** Turn the model's per-check answers into a result. Missing checks count as not met. */
export function scoreTicks(criteria, data, max) {
  const rows = new Map();
  for (const row of (data && (data.checks || data.criteria)) || []) {
    if (row && row.id != null && !rows.has(String(row.id))) rows.set(String(row.id), row);
  }
  const checks = criteria.map((c) => {
    const row = rows.get(String(c.id));
    const met = row ? truthyMet(row.met) : false;
    const evidence = row ? String(row.evidence ?? "") : "(not returned by the model)";
    return {
      id: c.id,
      description: c.description,
      points: c.points,
      met,
      evidence,
      modelMet: met,
      inconsistent: row ? evidenceContradictsMet(met, evidence) : false,
    };
  });
  const missing = criteria.length - checks.filter((c) => rows.has(String(c.id))).length;
  let misconception = String((data && data.misconception) || "").trim();
  if (/^(none|n\/a|no mistakes?)\.?$/i.test(misconception)) misconception = "";
  return {
    checks,
    total: totalOf(checks, max),
    confidence: clamp01(data && data.confidence),
    misconception: misconception.slice(0, 120),
    missing,
    inconsistent: checks.filter((c) => c.inconsistent).length,
  };
}

export function totalOf(checks, max) {
  const t = (checks || []).reduce((a, c) => a + (c.met ? Number(c.points) || 0 : 0), 0);
  return Math.max(0, Math.min(Number(max) || t, t));
}

/** Teacher override: flip one check. Returns a new checks array. */
export function toggleCheck(checks, id) {
  return checks.map((c) => {
    const met = c.id === id ? !c.met : c.met;
    return { ...c, met, overridden: met !== c.modelMet };
  });
}

/** True when the model's short reason disagrees with the yes/no tick (do not auto-flip the tick). */
export function evidenceContradictsMet(met, evidence) {
  const e = String(evidence || "").toLowerCase();
  if (!e) return false;
  const affirms = /\b(is (a |an )?correct|is present|is in the answer|appears in|found in|student (wrote|gave|named|listed)|quoted|contains|earned)\b/.test(e);
  const denies = /\b(not (in|listed|found|present|given|written|in the answer)|missing|absent|no evidence|does not (contain|mention|include|name|give)|did not|didn't)\b/.test(e);
  if (affirms && denies) return true;
  if (met && denies) return true;
  if (!met && affirms) return true;
  return false;
}

export function needsReview(result, threshold = 0.6) {
  if (!result) return false;
  if (result.missing > 0) return true;
  if (result.inconsistent > 0 || (result.checks || []).some((c) => c.inconsistent)) return true;
  const conf = result.confidence;
  const leg = result.legibility;
  return (conf != null && conf < threshold) || (leg != null && leg < threshold);
}

/** Class stats built ONLY from marks and check outcomes. No names, labels, images or transcriptions. */
export function classStats(test, scripts) {
  const marked = scripts.filter((s) => s.result && Array.isArray(s.result.checks));
  const n = marked.length;
  const totals = marked.map((s) => s.result.total);
  const mean = n ? totals.reduce((a, b) => a + b, 0) / n : 0;
  const sorted = [...totals].sort((a, b) => a - b);
  const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
  const distribution = Array.from({ length: test.max + 1 }, (_, m) => totals.filter((t) => t === m).length);
  const perCheck = test.criteria.map((c) => {
    const met = marked.filter((s) => (s.result.checks.find((x) => x.id === c.id) || {}).met).length;
    return { id: c.id, description: c.description, points: c.points, met, missed: n - met, pctMet: n ? Math.round((100 * met) / n) : 0 };
  });
  const tagCounts = new Map();
  for (const s of marked) {
    const tag = normaliseTag(s.result.misconception);
    if (tag) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
  }
  const misconceptions = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([tag, count]) => ({ tag, count }));
  return { n, mean, median, distribution, perCheck, misconceptions };
}

function normaliseTag(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9 ,'-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

/** The exact payload that leaves the device for the cloud report. Teacher sees it before sending. */
export function anonymisedPayload(test, stats, { includeMisconceptions = true } = {}) {
  const p = {
    question: test.question,
    max_mark: test.max,
    scripts_marked: stats.n,
    mean_mark: Math.round(stats.mean * 10) / 10,
    median_mark: stats.median,
    mark_distribution: Object.fromEntries(stats.distribution.map((c, m) => [String(m), c])),
    checks: stats.perCheck.map((c) => ({ check: c.description, scripts_met: c.met, scripts_missed: c.missed })),
  };
  if (includeMisconceptions && stats.misconceptions.length) {
    p.misconception_tags = stats.misconceptions.map((m) => ({ tag: m.tag, scripts: m.count }));
  }
  return p;
}

export function csvFor(test, scripts) {
  const head = ["script", "total", "max", ...test.criteria.map((c) => c.description), "marked_by", "teacher_changed", "needs_review", "active_seconds"];
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.map(esc).join(",")];
  for (const s of scripts) {
    const r = s.result;
    const row = [s.label, r ? r.total : "", test.max];
    for (const c of test.criteria) {
      const x = r && r.checks.find((k) => k.id === c.id);
      row.push(x ? (x.met ? 1 : 0) : "");
    }
    row.push(r ? r.source : "", r ? (r.checks.some((c) => c.overridden) ? "yes" : "no") : "", r ? (r.review ? "yes" : "no") : "", r ? (r.ms / 1000).toFixed(1) : "");
    lines.push(row.map(esc).join(","));
  }
  return lines.join("\n") + "\n";
}
