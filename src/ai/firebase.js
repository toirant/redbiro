// Firebase AI Logic setup. One Firebase app, App Check, optional Remote Config, and a factory for
// hybrid GenerativeModel instances (one per task, because schema and mode are per instance).
import { initializeApp } from "firebase/app";
import { chooseAppCheck } from "./appcheck-config.js";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from "firebase/ai";

const env = import.meta.env;

const realConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

/** True when a real Firebase project is wired in, so the cloud half of the hybrid is usable. */
export const cloudConfigured = !!(realConfig.apiKey && realConfig.projectId && realConfig.appId);

// Without a project we still go through Firebase AI Logic, but only ever in ONLY_ON_DEVICE mode,
// which never touches the network. The SDK just needs non-empty fields to construct.
const LOCAL_ONLY_CONFIG = { apiKey: "local-only", projectId: "redbiro-local", appId: "1:000000000000:web:local" };

export const app = initializeApp(cloudConfigured ? realConfig : LOCAL_ONLY_CONFIG);

// Defaults, overridable from Firebase Remote Config when a project is configured.
export const settings = {
  cloud_model: env.VITE_CLOUD_MODEL || "gemini-4-hydrogen",
  fallback_model: env.VITE_FALLBACK_MODEL || "gemini-3.5-flash-lite",
  review_threshold: 0.6,
};

let appCheckReady = Promise.resolve();
export const appCheck = cloudConfigured ? chooseAppCheck(env, location.hostname) : { provider: "none" };
if (cloudConfigured) {
  appCheckReady = (async () => {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } = await import("firebase/app-check");
    if (appCheck.debugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheck.debugToken;
    if (appCheck.provider === "none") {
      console.warn("[RedBiro] No reCAPTCHA site key set: cloud calls will be rejected while App Check is enforced.");
    }
    const provider = appCheck.provider === "enterprise"
      ? new ReCaptchaEnterpriseProvider(appCheck.siteKey)
      : new ReCaptchaV3Provider(appCheck.siteKey);
    initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  })().catch((e) => console.warn("[RedBiro] App Check init failed", e));
}

export async function loadRemoteConfig() {
  if (!cloudConfigured || !navigator.onLine) return settings;
  try {
    const { getRemoteConfig, fetchAndActivate, getAll } = await import("firebase/remote-config");
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    rc.defaultConfig = { ...settings };
    await fetchAndActivate(rc);
    const all = getAll(rc);
    if (all.cloud_model) settings.cloud_model = all.cloud_model.asString() || settings.cloud_model;
    if (all.fallback_model) settings.fallback_model = all.fallback_model.asString() || settings.fallback_model;
    if (all.review_threshold) settings.review_threshold = all.review_threshold.asNumber() || settings.review_threshold;
  } catch (e) {
    console.warn("[RedBiro] Remote Config unavailable, using defaults", e);
  }
  return settings;
}

let ai;
function getAIInstance() {
  if (!ai) ai = getAI(app, { backend: new GoogleAIBackend() });
  return ai;
}

export { InferenceMode, InferenceSource };

const TEXT_EN = { type: "text", languages: ["en"] };

/**
 * @param {object} o
 * @param {string} o.mode  one of InferenceMode.*
 * @param {object} o.schema JSON schema for structured output (used on both sides)
 * @param {boolean} o.image whether the on-device session must accept images
 * @param {string} o.system system instruction
 * @param {string} o.cloudModel cloud model name
 */
export function makeModel({ mode, schema, image, system, cloudModel }) {
  return getGenerativeModel(getAIInstance(), {
    mode,
    inCloudParams: {
      model: cloudModel || settings.fallback_model,
      systemInstruction: system,
      generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1 },
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: image ? [TEXT_EN, { type: "image" }] : [TEXT_EN],
        expectedOutputs: [TEXT_EN],
        ...(system ? { initialPrompts: [{ role: "system", content: [{ type: "text", value: system }] }] } : {}),
      },
      promptOptions: { responseConstraint: schema },
    },
  });
}

export function whenAppCheckReady() {
  return appCheckReady;
}
