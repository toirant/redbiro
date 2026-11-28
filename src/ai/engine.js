// The hybrid engine. Every model call goes through Firebase AI Logic (firebase/ai) and reports
// where it actually ran (response.inferenceSource: ON_DEVICE or IN_CLOUD).
//
//   Per-script work (read handwriting, tick checks)  -> ONLY_ON_DEVICE with the privacy lock on,
//                                                       PREFER_ON_DEVICE when the teacher allows cloud.
//   Once-per-test work (build rubric, class report)   -> PREFER_IN_CLOUD (falls back to Nano offline).
import { cloudConfigured, makeModel, InferenceMode, InferenceSource, settings, whenAppCheckReady } from "./firebase.js";
import { parseJSON, BadJSONError } from "../lib/json.js";
import {
  SYSTEM_MARKER, transcribeSchema, tickSchema, rubricSchema, reportSchema,
  TRANSCRIBE_PROMPT, tickPrompt, rubricPrompt, reportPrompt, scoreTicks, clamp01,
} from "../lib/marking.js";
import { normalizeCriteria } from "../lib/rubric.js";

const TEXT_EN = { type: "text", languages: ["en"] };

export function hasPromptAPI() {
  return typeof self.LanguageModel !== "undefined";
}

/** 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'missing' */
export async function deviceAvailability() {
  if (!hasPromptAPI()) return "missing";
  try {
    return await self.LanguageModel.availability({ expectedInputs: [TEXT_EN, { type: "image" }], expectedOutputs: [TEXT_EN] });
  } catch (e) {
    console.warn("[RedBiro] availability() failed", e);
    return "unavailable";
  }
}

const models = new Map();
function model(kind, mode) {
  const key = kind + "|" + mode;
  if (!models.has(key)) {
    const cfg = {
      transcribe: { schema: transcribeSchema, image: true, system: SYSTEM_MARKER, cloudModel: settings.fallback_model },
      tick: { schema: tickSchema, image: false, system: SYSTEM_MARKER, cloudModel: settings.fallback_model },
      rubric: { schema: rubricSchema, image: false, system: "You help teachers write fair marking rubrics. Reply only with JSON.", cloudModel: settings.cloud_model },
      report: { schema: reportSchema, image: false, system: "You coach teachers using anonymised class statistics. Reply only with JSON.", cloudModel: settings.cloud_model },
    }[kind];
    models.set(key, makeModel({ mode, ...cfg }));
  }
  return models.get(key);
}

/** Must be called from a click: starts (or confirms) the Gemini Nano download via Firebase AI Logic. */
export async function initializeDevice(onProgress) {
  if (!hasPromptAPI()) throw new Error("This browser has no on-device model (Chrome Prompt API missing).");
  const m = model("transcribe", InferenceMode.ONLY_ON_DEVICE);
  await m.initializeDeviceModel((p) => onProgress && onProgress(p));
}

function markingMode(privacyLock) {
  if (privacyLock || !cloudConfigured) return InferenceMode.ONLY_ON_DEVICE;
  return InferenceMode.PREFER_ON_DEVICE;
}
function planningMode() {
  return cloudConfigured ? InferenceMode.PREFER_IN_CLOUD : InferenceMode.ONLY_ON_DEVICE;
}

async function guardDevice(mode) {
  // With no Prompt API the SDK has no on-device adapter and would silently use the cloud.
  // The privacy lock must never allow that, so refuse here (and give a clear message when
  // Chrome has the API but the model is unavailable on this hardware or by policy).
  if (mode === InferenceMode.ONLY_ON_DEVICE && (!hasPromptAPI() || (await deviceAvailability()) === "unavailable")) {
    const e = new Error("Gemini Nano is not available in this browser, and the privacy lock keeps student work off the cloud.");
    e.name = "NoDeviceModel";
    throw e;
  }
}

async function blobToPart(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { inlineData: { data: btoa(bin), mimeType: blob.type || "image/jpeg" } };
}

/** generateContent + JSON parse, retrying once on broken JSON. Returns {data, source, ms, raw}. */
async function callJSON(kind, mode, parts, { signal } = {}) {
  await guardDevice(mode);
  if (mode !== InferenceMode.ONLY_ON_DEVICE) await whenAppCheckReady();
  const m = model(kind, mode);
  let ms = 0;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal && signal.aborted) throw new DOMException("Stopped", "AbortError");
    const t0 = performance.now();
    let res;
    try {
      // 5 minutes: CPU Nano can take well over a minute per call; the SDK default is 180 s.
        res = await m.generateContent(parts, { timeout: 300_000, ...(signal ? { signal } : {}) });
    } finally {
      ms += performance.now() - t0;
    }
    const raw = res.response.text();
    // SDK values are "on_device" / "in_cloud"; normalise for the UI.
    const source = res.response.inferenceSource === InferenceSource.ON_DEVICE ? "ON_DEVICE" : "IN_CLOUD";
    try {
      return { data: parseJSON(raw), source, ms, raw };
    } catch (e) {
      lastErr = e;
      if (!(e instanceof BadJSONError)) throw e;
      console.warn(`[RedBiro] ${kind}: bad JSON on attempt ${attempt + 1}, retrying`, e.raw);
    }
  }
  lastErr.ms = ms;
  throw lastErr;
}

/** Read one script photo (on-device unless the teacher unlocked cloud). */
export async function transcribe(imageBlob, { privacyLock = true, signal } = {}) {
  const mode = markingMode(privacyLock);
  const r = await callJSON("transcribe", mode, [TRANSCRIBE_PROMPT, await blobToPart(imageBlob)], { signal });
  return {
    transcription: String(r.data.transcription ?? ""),
    legibility: clamp01(r.data.legibility),
    source: r.source,
    ms: r.ms,
    bytesUploaded: r.source === "IN_CLOUD" ? imageBlob.size : 0,
  };
}

/** Tick each one-point check against the transcription; the page totals. */
export async function tick(test, transcription, { privacyLock = true, signal } = {}) {
  const mode = markingMode(privacyLock);
  const r = await callJSON("tick", mode, tickPrompt(test, transcription), { signal });
  return { ...scoreTicks(test.criteria, r.data, test.max), source: r.source, ms: r.ms };
}

/** Full per-script mark: read, then tick. Reuses an existing transcription if given. */
export async function markScript(test, script, opts = {}) {
  let tr = script.result && script.result.transcription && !opts.reread
    ? { transcription: script.result.transcription, legibility: script.result.legibility, source: script.result.readSource, ms: 0, bytesUploaded: 0 }
    : null;
  if (!tr) tr = await transcribe(script.image, opts);
  const t = await tick(test, tr.transcription, opts);
  const sources = new Set([tr.source, t.source]);
  return {
    ...t,
    transcription: tr.transcription,
    legibility: tr.legibility,
    readSource: tr.source,
    source: sources.has("IN_CLOUD") ? "IN_CLOUD" : "ON_DEVICE",
    ms: (tr.ms || 0) + t.ms,
    bytesUploaded: tr.bytesUploaded,
    markedAt: Date.now(),
  };
}

/** Question + marking guide (+ optional photo/PDF of the paper) -> one-point checks. */
export async function buildRubric(test, attachment) {
  const parts = [rubricPrompt(test)];
  if (attachment) parts.push(await blobToPart(attachment));
  const mode = planningMode();
  const r = await callJSON("rubric", mode, parts);
  return { criteria: normalizeCriteria(r.data.checks || r.data.criteria), source: r.source, ms: r.ms };
}

/** Anonymised class statistics -> common mistakes and a re-teach plan. */
export async function reteachReport(payload) {
  const r = await callJSON("report", planningMode(), reportPrompt(payload));
  return { report: r.data, source: r.source, ms: r.ms, at: Date.now() };
}

export { cloudConfigured };
