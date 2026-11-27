// Small models sometimes wrap JSON in fences or add trailing commas. Be forgiving, then fail loudly.
export class BadJSONError extends Error {
  constructor(raw) {
    super("The model did not return valid JSON.");
    this.name = "BadJSONError";
    this.raw = String(raw ?? "").slice(0, 400);
  }
}

function tryParse(s) {
  try { return JSON.parse(s); } catch { /* fall through */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, "$1")); } catch { /* fall through */ }
  return undefined;
}

export function extractFirstObject(s) {
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

export function parseJSON(raw) {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw !== "string") throw new BadJSONError(raw);
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  else s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  const direct = tryParse(s);
  if (direct !== undefined && direct !== null && typeof direct === "object") return direct;
  const extracted = extractFirstObject(s);
  if (extracted) {
    const o = tryParse(extracted);
    if (o !== undefined) return o;
  }
  throw new BadJSONError(raw);
}
