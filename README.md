# RedBiro: mark a whole class of handwritten scripts on your laptop

RedBiro is a Chrome web app for teachers of very large classes. The teacher photographs each pupil's handwritten answer.
**Gemini Nano runs on the laptop.** It reads the handwriting and ticks each point of the rubric. RedBiro adds up the mark and the teacher reviews it.
**Gemini in the cloud** is used only twice per test, for work that involves no student data: building the rubric, and writing the re-teach report from **anonymised class totals**.

**Live app:** https://redbiro.vercel.app (open in desktop Chrome with Gemini Nano for on-device marking; add `?mock=1` to try it with the test double)

**Demo video:** [RedBiro — Mark a whole class on your laptop](https://www.youtube.com/watch?v=VV8ALToC-tY) (English, 2:49). A real Gemini Nano run on a laptop CPU, using the eight synthetic sample scripts.

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with **Firebase AI Logic hybrid inference** (`firebase/ai`, `getGenerativeModel({ mode: InferenceMode.* })`).

> "Red biro" is what many West African teachers call the red pen they mark with.

## Why hybrid, and why this split

Teachers in big classes (Nigeria's 2024/25 school census reports about 60 learners per classroom, and press reports describe classes of 100+) spend weekends marking, so feedback arrives late.
The marking work is high-volume, it involves minors' work, and it often happens offline. The planning work is low-volume, needs stronger reasoning, and involves no pupil data.

| Job | Runs where | Firebase AI Logic mode | Why |
|---|---|---|---|
| Read one script photo (handwriting to text) | **On-device** (Gemini Nano, multimodal) | `ONLY_ON_DEVICE` with the privacy lock on (default), `PREFER_ON_DEVICE` if the teacher allows cloud fallback | Pupils' work never leaves the laptop. Works offline. No per-script cost. 60–150 scripts per class would burn a shared free cloud quota. |
| Tick each one-point check yes/no | **On-device** | same | Small yes/no judgements suit a small model. **The page totals the ticks**, so Nano never does arithmetic. |
| Question + model answer (or a photo/PDF of the paper) to one-point checks that sum to the max mark | **Cloud** (Gemini, `gemini-4-hydrogen` by default) | `PREFER_IN_CLOUD`, falls back to Nano when offline | Runs once per test. Needs subject knowledge. PDFs are cloud-only. No pupil data. |
| Class report: common mistakes, 10-minute re-teach plan, practice questions | **Cloud** | `PREFER_IN_CLOUD`, falls back to Nano when offline | Runs once per class. Input is **anonymised per-check counts** (plus optional generic mistake tags). The teacher sees the exact JSON payload before sending. |

Every result shows where it ran, read from `response.inferenceSource`: **🔒 On this laptop** (`ON_DEVICE`) or **☁ Cloud** (`IN_CLOUD`).
The footer keeps a running count: scripts marked on this laptop, scripts marked in the cloud, and KB of student work uploaded (0 with the privacy lock on).

### Privacy lock: a guard the SDK doesn't give you
If Chrome has no `LanguageModel` (Prompt API), Firebase AI Logic creates no on-device adapter and sends the request to the cloud, **even in `ONLY_ON_DEVICE` mode**.
RedBiro checks `LanguageModel.availability()` before every locked call and refuses to send anything rather than quietly uploading a pupil's script ([`src/ai/engine.js`](src/ai/engine.js), `guardDevice`). The end-to-end test checks this.

## How marking works (the method that tested best)
1. The rubric is split into **N one-point checks** that must add up to the max mark. The app won't mark until they do.
2. **Call 1 (image + text, on-device):** Nano transcribes the photo exactly as written, with a legibility score. The output is strict JSON via `responseConstraint`.
3. **Call 2 (text, on-device):** Nano answers met yes/no for every check, with a short quote as evidence, a confidence score and a generic "main mistake" tag.
4. The **page adds up the ticks**. Any check the model leaves out counts as not met, and the script is flagged for review.
5. If the JSON is broken, RedBiro retries once automatically. Firebase AI Logic opens a fresh Nano session for each request, so one script can't affect the next.
6. The timer counts only active model time. Low confidence or legibility (threshold `review_threshold`, set in Remote Config, default 0.6) flags the script as **Needs your check**.
7. The teacher clicks any ✓/✗ to override it. The total updates, and the change is marked "changed by you" and exported in the CSV.

## Firebase products used
- **Firebase AI Logic** (`firebase/ai`): hybrid inference with `InferenceMode.ONLY_ON_DEVICE`, `PREFER_ON_DEVICE` and `PREFER_IN_CLOUD`; `initializeDeviceModel()` with download progress; structured output on both sides (`onDeviceParams.promptOptions.responseConstraint` and `inCloudParams.generationConfig.responseSchema`); and `inferenceSource`. See [`src/ai/firebase.js`](src/ai/firebase.js) and [`src/ai/engine.js`](src/ai/engine.js).
- **App Check** (required by AI Logic): `ReCaptchaEnterpriseProvider` for the hosted app (falls back to `ReCaptchaV3Provider` for an existing Classic key), or the debug provider on localhost only. See [`src/ai/appcheck-config.js`](src/ai/appcheck-config.js).
- **Remote Config** (optional): `cloud_model`, `fallback_model`, `review_threshold`.
- Gemini Developer API on the **Spark (no-cost) plan**, with no billing account.

Data (tests, photos, marks) lives in the browser's **IndexedDB**. A service worker caches the app shell, so marking works with no internet at all.

## Run it

Requirements for on-device marking: **desktop Chrome 139+**. Turn on `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, then restart Chrome.
Hardware: a GPU with more than 4 GB VRAM, **or** 16 GB+ RAM with 4+ CPU cores, plus about 22 GB of free disk for the one-time model download.
On a CPU-only laptop, expect about two to four minutes of wall time per script. A 27 Nov 2026 run on real Gemini Nano (CPU only) took about 113 seconds of model time per script; later runs, including the demo video, were still about two minutes of model time (Amaka 115.9 s). The app transcribes the photo once, then ticks every check against that text in a second call; re-marking reuses the transcription.

```bash
npm install
npm run dev            # http://localhost:5173  (on-device only until you add Firebase config)
npm test               # unit tests (vitest)
npm run lint
npm run build && npx vite preview --port 4173 & python3 tests/e2e_mock.py   # headless end-to-end test (needs Playwright + Chrome)
```

1. Click **Try the demo class**. It loads 8 *synthetic* scripts (computer-drawn in handwriting fonts, not real pupils) and a states-of-matter question.
2. If the status bar says **Get Gemini Nano**, click it once to start the download.
3. **Rubric** tab: click **Build checks with Gemini**. **Scripts** tab: click **Mark 8 scripts on this laptop**. Then go through **Review** and **Class report**.

### Connect the cloud half (free, no card)
1. Go to <https://console.firebase.google.com>, **Create a project** (Google Analytics not needed). It starts on the free **Spark** plan; don't upgrade.
2. **Build → AI Logic → Get started → Gemini Developer API** (the no-cost option). Follow the workflow; it enables the APIs and enforces App Check.
3. **Project settings → Your apps → Web app (</>)**. Register it and copy the config values into `.env.local` (see [`.env.example`](.env.example)).
4. App Check: new reCAPTCHA Classic (v3) keys can no longer be created ([migration overview](https://docs.cloud.google.com/recaptcha/docs/migration-overview)), so use **reCAPTCHA Enterprise**. Firebase console calls it **Fraud Defense**.
   - Go to **Security → App Check → Apps → your web app → reCAPTCHA Enterprise / Fraud Defense**.
   - Create a **website** key in the same Google Cloud project, for your hosting domain (e.g. `redbiro.vercel.app`), and register it there.
   - Put the key ID (the site key) in `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`.
   - If you already have a Classic v3 key, `VITE_RECAPTCHA_SITE_KEY` still works and is used only when the Enterprise variable is empty.
   For localhost, set `VITE_APPCHECK_DEBUG=true` instead (the debug provider is ignored on any other hostname), open the app, copy the debug token from the console, and register it under **Manage debug tokens**.
5. Optional: under **Remote Config**, add `cloud_model`, `fallback_model` and `review_threshold`.

### Testing without Gemini Nano
Add `?mock=1` to the URL to install a **test double** for `window.LanguageModel` ([`src/ai/mock-lm.js`](src/ai/mock-lm.js)). It answers with simple keyword rules.
Every call still goes through Firebase AI Logic (ChromeAdapter, `responseConstraint`, `inferenceSource`), so the whole app can be tested in CI or headless Chrome.
A striped **MOCK MODEL** banner is shown the whole time. Mock marks are not real marks.

Without Nano and without mock, the privacy lock refuses to mark. If a Firebase project is configured, turning the lock off lets marking fall back to the cloud (`PREFER_ON_DEVICE`), so the app works in any browser, with the teacher's explicit choice.

## Results so far (honest)
- An earlier go/no-go page using the same per-point method ran on real Gemini Nano (CPU) on my laptop. On **3 synthetic scripts** it transcribed all three correctly, matched the expected mark exactly on **2 of 3**, and was **within 1 mark on all 3**.
  Synthetic scripts are easier than real handwriting, so this shows only that the method works. It is not a measure of accuracy on real pupils' work.
- The [demo video](https://www.youtube.com/watch?v=VV8ALToC-tY) is a later real-Nano run of the **8 synthetic sample scripts**. All 8 were marked on the laptop (**0** marked in the cloud, **0 KB** of student work uploaded). Model time was about two minutes per script; wall time on a laptop CPU can be about two to four minutes. Amaka (expected 6) was marked 6/6. Other scripts in that run did not all match the expected sample marks. The video shows the class report totals, distribution, per-check bars, mistake tags and the anonymised JSON payload; it does not show a finished cloud re-teach report.
- Not yet measured: accuracy on real pupils' handwriting, and time saved per class.

## Project layout
```
src/ai/firebase.js   Firebase app, App Check, Remote Config, hybrid model factory
src/ai/appcheck-config.js  picks reCAPTCHA Enterprise / v3 / debug provider
src/ai/engine.js     transcribe / tick / buildRubric / reteachReport, privacy guard, JSON retry
src/ai/mock-lm.js    test double for window.LanguageModel (?mock=1 only)
src/lib/rubric.js    one-point checks: normalise, sum, offline rubric splitter
src/lib/marking.js   prompts, schemas, scoring, overrides, anonymised class stats, CSV
src/lib/json.js      forgiving JSON parsing for small-model output
src/lib/store.js     IndexedDB
src/main.js          UI (vanilla JS, no framework)
public/samples/      8 synthetic scripts + expected marks (scripts/make_samples.py)
tests/               vitest unit tests + Playwright end-to-end test (mock)
```

## License
[Apache-2.0](LICENSE). Sample images use Google Fonts (SIL Open Font License) and are synthetic.
