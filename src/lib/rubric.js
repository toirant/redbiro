// Rubric helpers: split a teacher's marking guide into one-point checks that sum to the max mark.
// The local parser is a no-network fallback; the cloud model (or the teacher) usually builds the list.

export function slug(s) {
  const t = String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return t || "c";
}

export function criteriaSum(list) {
  return (list || []).reduce((a, c) => a + (Number(c.points) || 0), 0);
}

export function criteriaReady(list, max) {
  return !!(list && list.length && criteriaSum(list) === Number(max));
}

export function normalizeCriteria(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const points = Math.round(Number(raw.points ?? 1));
    if (!Number.isFinite(points) || points < 1) continue;
    const description = String(raw.description || raw.id || "").trim();
    if (!description) continue;
    let id = String(raw.id || slug(description)).trim() || slug(description);
    id = slug(id);
    let n = 2;
    const base = id;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    out.push({ id, description, points });
  }
  return out;
}

function cleanItem(s) {
  return String(s || "").replace(/\s+/g, " ").trim().replace(/^[.\-–—]\s*/, "").replace(/[.\s]+$/, "");
}
function stripMaxHint(s) {
  return String(s || "").replace(/\s*\(max(?:imum)?\s*\d+\)\.?\s*$/i, "").replace(/\s*\.\s*$/, "").trim();
}
function splitItemList(s) {
  const parts = stripMaxHint(s).split(/\s*,\s*|\s*;\s*|\s+and\s+/i).map(cleanItem).filter(Boolean);
  if (!parts.length || parts.some((p) => p.split(/\s+/).length > 6)) return [];
  return parts;
}
function parseNamedList(s) {
  return stripMaxHint(s).split(/\s*;\s*/).map((part) => {
    const m = part.match(/^([^:]+):\s*(.+)$/);
    if (m) return { name: cleanItem(m[1]), hint: cleanItem(m[2]) };
    const name = cleanItem(part);
    return name ? { name } : null;
  }).filter(Boolean);
}
function extractItems(rest) {
  const s = stripMaxHint(rest);
  const eg = s.split(/\be\.g\.?\s*/i);
  if (eg[1] && /;/.test(eg[1]) && /:/.test(eg[1])) return parseNamedList(eg[1]);
  if (/;/.test(s) && /:/.test(s)) {
    const chunk = s.includes("e.g.") ? s : s.slice(Math.max(0, s.search(/[A-Za-z][^;:]{0,40}:/)));
    const named = parseNamedList(chunk.includes(":") ? chunk.slice(chunk.indexOf(chunk.match(/[A-Za-z]/)[0])) : chunk);
    if (named.length >= 2) return named;
  }
  const parens = [...s.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
  for (const p of parens) {
    if (/^max/i.test(p.trim())) continue;
    const items = splitItemList(p);
    if (items.length >= 2) return items.map((name) => ({ name }));
  }
  const colon = s.match(/:\s*(.+)$/);
  if (colon) {
    const items = splitItemList(colon[1]);
    if (items.length >= 2) return items.map((name) => ({ name }));
  }
  return [];
}
function isAdviceClause(s) {
  return /^(ignore|do not|don't|an example under the wrong|spelling)\b/i.test(s);
}
function rubricClauses(text) {
  const lines = String(text || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    for (const part of line.split(/\s+and\s+(?=\d+\s*marks?\b)|\.\s+(?=\d+\s*marks?\b)/i)) {
      const t = part.trim().replace(/\s*\.$/, "");
      if (t) out.push(t);
    }
  }
  return out;
}
function criterionForItem(item, pts, asExample) {
  const name = item.name || item;
  const hint = item.hint ? ` (${item.hint})` : "";
  const description = asExample || item.hint ? `Correct ${name} example${hint}` : `Names ${name}`;
  return { id: slug((asExample ? "ex-" : "") + name), description, points: pts };
}

/** Offline fallback: parse "1 mark for each ..." style guides into checks. */
export function parseRubricLocal(rubric) {
  const criteria = [];
  let lastItems = [];
  for (const clause of rubricClauses(rubric)) {
    if (isAdviceClause(clause)) continue;
    const each = clause.match(/^(\d+)\s*marks?\s+for each\b\s*(.*)$/i);
    if (each) {
      const pts = parseInt(each[1], 10) || 1;
      const rest = each[2].trim();
      const asExample = /\bexamples?\b/i.test(rest);
      const items = extractItems(rest);
      if (items.length >= 2) {
        for (const item of items) criteria.push(criterionForItem(item, pts, asExample));
        lastItems = items;
        continue;
      }
      if (asExample && lastItems.length >= 2) {
        for (const item of lastItems) criteria.push(criterionForItem(item, pts, true));
      }
      continue;
    }
    const one = clause.match(/^(\d+)\s*marks?\s+(?:for|:\s*)\s*(.+)$/i);
    if (one) {
      const pts = parseInt(one[1], 10) || 1;
      const name = cleanItem(one[2]);
      if (!name || /^each\b/i.test(name)) continue;
      criteria.push({ id: slug(name), description: name, points: pts });
    }
  }
  return normalizeCriteria(criteria);
}

/** "1 | description" lines (the editable textarea format) -> criteria. */
export function parseCriteriaText(text) {
  const out = [];
  for (const line of String(text || "").split(/\n+/).map((s) => s.trim()).filter(Boolean)) {
    const m = line.match(/^(\d+)\s*[|:\-–—]\s*(.+)$/) || line.match(/^(\d+)\s+(.+)$/);
    if (m) out.push({ points: parseInt(m[1], 10), description: m[2].trim() });
    else out.push({ points: 1, description: line });
  }
  return normalizeCriteria(out);
}

export function criteriaToText(list) {
  return (list || []).map((c) => `${c.points} | ${c.description}`).join("\n");
}
