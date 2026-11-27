import { describe, it, expect } from "vitest";
import { chooseAppCheck } from "../src/ai/appcheck-config.js";

describe("App Check provider choice", () => {
  it("prefers reCAPTCHA Enterprise when its key is set", () => {
    expect(chooseAppCheck({ VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: "ent", VITE_RECAPTCHA_SITE_KEY: "v3" }, "redbiro.vercel.app"))
      .toEqual({ provider: "enterprise", siteKey: "ent", debugToken: null });
  });
  it("falls back to reCAPTCHA v3 when only the v3 key is set", () => {
    expect(chooseAppCheck({ VITE_RECAPTCHA_SITE_KEY: "v3" }, "redbiro.vercel.app")).toMatchObject({ provider: "v3", siteKey: "v3" });
  });
  it("uses the debug provider on localhost only", () => {
    expect(chooseAppCheck({ VITE_APPCHECK_DEBUG: "true" }, "localhost")).toMatchObject({ provider: "debug", debugToken: true });
    expect(chooseAppCheck({ VITE_APPCHECK_DEBUG_TOKEN: "tok" }, "127.0.0.1")).toMatchObject({ provider: "debug", debugToken: "tok" });
    expect(chooseAppCheck({ VITE_APPCHECK_DEBUG_TOKEN: "tok" }, "redbiro.vercel.app")).toMatchObject({ provider: "none", debugToken: null });
  });
  it("keeps the debug token alongside a site key on localhost", () => {
    expect(chooseAppCheck({ VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: "ent", VITE_APPCHECK_DEBUG: "true" }, "localhost"))
      .toEqual({ provider: "enterprise", siteKey: "ent", debugToken: true });
  });
  it("reports none when nothing is configured", () => {
    expect(chooseAppCheck({}, "redbiro.vercel.app").provider).toBe("none");
  });
});
