import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseRubricLocal, criteriaSum, criteriaReady, normalizeCriteria, parseCriteriaText } from "../src/lib/rubric.js";
import { parseJSON, BadJSONError } from "../src/lib/json.js";
import { scoreTicks, toggleCheck, totalOf, classStats, anonymisedPayload, needsReview, csvFor, tickPrompt, evidenceContradictsMet } from "../src/lib/marking.js";

const meta = JSON.parse(readFileSync(new URL("../public/samples/samples.json", import.meta.url)));

describe("rubric", () => {
  it("splits the demo marking guide into 6 one-point checks", () => {
    const list = parseRubricLocal(meta.guide);
    expect(list).toHaveLength(6);
    expect(criteriaSum(list)).toBe(6);
    expect(criteriaReady(list, 6)).toBe(true);
    expect(list.map((c) => c.description)[0]).toMatch(/solid/i);
  });
  it("normalises ids, drops empty and zero-point rows, de-duplicates ids", () => {
    const list = normalizeCriteria([{ description: "Names gas" }, { description: "Names gas" }, { description: "" }, { description: "x", points: 0 }]);
    expect(list.map((c) => c.id)).toEqual(["names-gas", "names-gas-2"]);
  });
  it("parses the editable text format", () => {
    expect(parseCriteriaText("1 | Names solid\n2 - Explains why\nPlain line")).toEqual([
      { id: "names-solid", description: "Names solid", points: 1 },
      { id: "explains-why", description: "Explains why", points: 2 },
      { id: "plain-line", description: "Plain line", points: 1 },
    ]);
  });
  it("is not ready when the sum does not match the max", () => {
    expect(criteriaReady([{ id: "a", description: "a", points: 1 }], 2)).toBe(false);
  });
});

describe("json", () => {
  it("accepts fenced JSON and trailing commas", () => {
    expect(parseJSON('```json\n{"a": [1,2,],}\n```')).toEqual({ a: [1, 2] });
  });
  it("extracts the first object from chatter", () => {
    expect(parseJSON('Sure! {"x": "y {z}"} hope this helps')).toEqual({ x: "y {z}" });
  });
  it("throws BadJSONError on garbage", () => {
    expect(() => parseJSON("no json here")).toThrow(BadJSONError);
  });
});

const test = { question: meta.question, guide: meta.guide, max: 6, criteria: normalizeCriteria(meta.checks.map((d) => ({ description: d }))) };

describe("marking", () => {
  it("totals ticks on the page and treats missing checks as not met", () => {
    const ids = test.criteria.map((c) => c.id);
    const r = scoreTicks(test.criteria, { checks: [{ id: ids[0], met: true, evidence: "solid" }, { id: ids[1], met: "true", evidence: "" }], confidence: 0.9, misconception: "none" }, 6);
    expect(r.total).toBe(2);
    expect(r.missing).toBe(4);
    expect(r.misconception).toBe("");
    expect(needsReview(r)).toBe(true);
  });
  it("teacher override flips one check and tracks the change", () => {
    const r = scoreTicks(test.criteria, { checks: test.criteria.map((c) => ({ id: c.id, met: true, evidence: "" })), confidence: 0.9, misconception: "none" }, 6);
    expect(r.total).toBe(6);
    const flipped = toggleCheck(r.checks, test.criteria[5].id);
    expect(totalOf(flipped, 6)).toBe(5);
    expect(flipped[5].overridden).toBe(true);
    const back = toggleCheck(flipped, test.criteria[5].id);
    expect(back[5].overridden).toBe(false);
    expect(needsReview(r)).toBe(false);
  });
  it("class stats and the cloud payload contain no names, labels or transcriptions", () => {
    const scripts = meta.scripts.map((s, i) => ({
      label: s.file,
      result: { ...scoreTicks(test.criteria, { checks: test.criteria.map((c, j) => ({ id: c.id, met: j < s.expected })), confidence: 0.8, misconception: i % 2 ? "Confuses steam with a liquid" : "none" }, 6), transcription: s.text },
    }));
    const st = classStats(test, scripts);
    expect(st.n).toBe(8);
    expect(st.distribution.reduce((a, b) => a + b, 0)).toBe(8);
    const payload = anonymisedPayload(test, st);
    const txt = JSON.stringify(payload);
    for (const s of meta.scripts) {
      expect(txt).not.toContain(s.file.replace(".png", ""));
      expect(txt).not.toMatch(new RegExp(s.text.split("\n")[0].replace(/[()]/g, "."), "i"));
    }
    expect(payload.misconception_tags[0]).toEqual({ tag: "confuses steam with a liquid", scripts: 4 });
    expect(anonymisedPayload(test, st, { includeMisconceptions: false }).misconception_tags).toBeUndefined();
    expect(csvFor(test, scripts).split("\n")[0]).toContain("Names solid");
  });
  it("tick prompt lists every check id and tells the model to judge only the student answer", () => {
    const p = tickPrompt(test, "Solid - ice");
    for (const c of test.criteria) expect(p).toContain(`id: ${c.id};`);
    expect(p).toMatch(/does the STUDENT ANSWER below contain/i);
    expect(p).toMatch(/acceptable answers/i);
    expect(p).toContain('"""Solid - ice"""');
    expect(p).toMatch(/at most 12 words/i);
  });
  it("flags a contradictory reason instead of silently accepting a missed tick", () => {
    expect(evidenceContradictsMet(false, "Ice is a correct solid example, but it is not listed in the answer.")).toBe(true);
    expect(evidenceContradictsMet(true, "not in the answer")).toBe(true);
    expect(evidenceContradictsMet(false, "not in the answer")).toBe(false);
    expect(evidenceContradictsMet(true, "Solid - ice")).toBe(false);
    const r = scoreTicks(test.criteria, {
      checks: test.criteria.map((c, i) => ({
        id: c.id,
        met: i !== 3,
        evidence: i === 3 ? "Ice is a correct solid example, but it is not listed in the answer." : c.description,
      })),
      confidence: 0.8,
      misconception: "none",
    }, 6);
    expect(r.total).toBe(5);
    expect(r.checks[3].inconsistent).toBe(true);
    expect(r.inconsistent).toBe(1);
    expect(needsReview(r)).toBe(true);
  });
});
