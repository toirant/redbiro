// TEST DOUBLE ONLY. Installs a fake window.LanguageModel so the real Firebase AI Logic code path
// (ChromeAdapter -> session.prompt with responseConstraint) can be exercised in browsers that have
// no Gemini Nano (CI, headless Chrome, older laptops). Enabled only with ?mock=1; the UI shows a
// loud "Mock model" banner whenever it is active. It never produces real marks.
import { parseRubricLocal } from "../lib/rubric.js";

const STOP = new Set(["names", "name", "correct", "correctly", "example", "examples", "gives", "give", "state", "states", "matter",
  "student", "mark", "marks", "that", "with", "this", "from", "which", "their", "matches", "matching", "each", "one", "under", "the", "and", "for", "its", "as", "of", "a", "an", "e.g", "eg"]);

let samplesPromise;
function samples() {
  if (!samplesPromise) {
    samplesPromise = fetch(new URL("samples/samples.json", document.baseURI)).then((r) => (r.ok ? r.json() : { scripts: [] })).catch(() => ({ scripts: [] }));
  }
  return samplesPromise;
}

const words = (s) => String(s).toLowerCase().match(/[a-z]+/g) || [];

function mockTick(prompt) {
  const answer = (prompt.match(/"""([\s\S]*?)"""/) || [])[1] || "";
  const lines = answer.toLowerCase().split(/\n|\.|;/);
  const checkLines = [...prompt.matchAll(/^- id: ([^;]+); points: \d+; (.+)$/gm)];
  const checks = checkLines.map(([, id, desc]) => {
    const alts = ((desc.match(/\(([^)]+)\)/) || [])[1] || "").toLowerCase().split(/[,/]| or /).map((s) => s.trim()).filter(Boolean);
    const keys = words(desc.replace(/\([^)]*\)/g, "")).filter((w) => w.length > 2 && !STOP.has(w));
    let met;
    if (alts.length) {
      met = lines.some((l) => keys.every((k) => l.includes(k)) && alts.some((a) => l.includes(a)));
    } else {
      met = keys.length > 0 && keys.every((k) => answer.toLowerCase().includes(k));
    }
    return { id: id.trim(), met, evidence: met ? "found in answer (mock)" : "not found (mock)" };
  });
  return { checks, confidence: 0.8, misconception: checks.some((c) => !c.met) ? "mixes up states and their examples" : "none" };
}

async function respond(messages, options) {
  const schema = (options && options.responseConstraint) || {};
  const props = schema.properties || {};
  const parts = (Array.isArray(messages) ? messages : [{ content: [{ type: "text", value: String(messages) }] }])
    .flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: "text", value: m.content }]));
  const text = parts.filter((p) => p.type === "text").map((p) => p.value).join("\n");
  await new Promise((r) => setTimeout(r, 250));
  if (props.transcription) {
    const hint = self.__redbiroMockHint || "";
    const db = await samples();
    const hit = (db.scripts || []).find((s) => hint && hint.includes(s.file.replace(/\.(png|jpe?g)$/i, "")));
    return { transcription: hit ? hit.text : "Solid - ice\nLiquid - water", legibility: hit ? 0.9 : 0.5 };
  }
  if (props.headline) {
    const payload = JSON.parse((text.match(/CLASS STATISTICS \(JSON\):\n([\s\S]*?)\n\nWrite/) || [])[1] || "{}");
    const worst = [...(payload.checks || [])].sort((a, b) => b.scripts_missed - a.scripts_missed).slice(0, 3);
    return {
      headline: `Mock report: ${payload.scripts_marked || 0} scripts, mean ${payload.mean_mark ?? "?"} of ${payload.max_mark ?? "?"}.`,
      common_mistakes: worst.map((c) => ({ mistake: `Missed: ${c.check}`, share: `${c.scripts_missed} of ${payload.scripts_marked} scripts`, reteach: "Mock tip: model one worked example, then cold-call." })),
      reteach_plan: ["Mock step 1: show the most-missed check", "Mock step 2: pair practice", "Mock step 3: exit ticket"],
      practice_questions: ["Mock question 1", "Mock question 2", "Mock question 3"],
    };
  }
  if (props.checks && schema.properties.checks.items.properties.met) return mockTick(text);
  if (props.checks) {
    const guide = (text.match(/MARKING GUIDE \/ MODEL ANSWER:\n([\s\S]*?)\n\nMAXIMUM MARKS/) || [])[1] || "";
    return { checks: parseRubricLocal(guide).map((c) => ({ description: c.description, points: c.points })) };
  }
  return { ok: true };
}

export function installMockLanguageModel() {
  if (self.__redbiroMock) return;
  self.__redbiroMock = true;
  self.LanguageModel = {
    async availability() { return "available"; },
    async params() { return { defaultTopK: 3, maxTopK: 8, defaultTemperature: 1, maxTemperature: 2 }; },
    async create(opts = {}) {
      if (opts.monitor) {
        const target = new EventTarget();
        opts.monitor(target);
        setTimeout(() => { const e = new Event("downloadprogress"); e.loaded = 1; target.dispatchEvent(e); }, 10);
      }
      return {
        async prompt(messages, options) { return JSON.stringify(await respond(messages, options)); },
        promptStreaming() { throw new Error("not mocked"); },
        destroy() {},
        clone() { return this; },
      };
    },
  };
}
