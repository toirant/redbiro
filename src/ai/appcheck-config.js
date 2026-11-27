// Decide which App Check provider to use. Pure, so it can be unit-tested.
// New reCAPTCHA Classic (v3) keys can no longer be created, so reCAPTCHA Enterprise
// (Firebase console: "Fraud Defense") is preferred; v3 stays as a fallback for existing keys.
export function chooseAppCheck(env, hostname = "") {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);
  let debugToken = null;
  if (env.VITE_APPCHECK_DEBUG_TOKEN) debugToken = env.VITE_APPCHECK_DEBUG_TOKEN;
  else if (env.VITE_APPCHECK_DEBUG === "true") debugToken = true;
  // The debug provider is for local development only; never enable it on a hosted domain.
  if (!local) debugToken = null;
  if (env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY) return { provider: "enterprise", siteKey: env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY, debugToken };
  if (env.VITE_RECAPTCHA_SITE_KEY) return { provider: "v3", siteKey: env.VITE_RECAPTCHA_SITE_KEY, debugToken };
  // No key: only useful with a debug token on localhost. A placeholder v3 provider keeps the SDK happy.
  return { provider: debugToken ? "debug" : "none", siteKey: "debug-provider-only", debugToken };
}
