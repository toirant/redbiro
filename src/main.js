import "./styles.css";
import { store, uid } from "./lib/store.js";
import { criteriaSum, criteriaReady, parseRubricLocal, normalizeCriteria, slug } from "./lib/rubric.js";
import { toggleCheck, totalOf, needsReview, classStats, anonymisedPayload, csvFor } from "./lib/marking.js";
import { settings, loadRemoteConfig } from "./ai/firebase.js";

const params = new URLSearchParams(location.search);
const MOCK = params.get("mock") === "1";
if (MOCK) {
  const { installMockLanguageModel } = await import("./ai/mock-lm.js");
  installMockLanguageModel();
}
const engine = await import("./ai/engine.js");
const { cloudConfigured } = engine;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LONG_EDGE = 768;

const S = {
  tests: [],
  test: null,
  scripts: [],
  tab: "rubric",
  privacyLock: cloudConfigured ? localStorage.getItem("redbiro.privacyLock") !== "off" : true,
  device: "checking",
  deviceProgress: null,
  online: navigator.onLine,
  busy: null, // { kind, label, startedAt, done, total, current }
  stop: false,
  includeTags: true,
  filter: "all",
  error: null,
  rubricSource: null,
};

const urls = new Map();
function imgURL(script) {
  if (!urls.has(script.id)) urls.set(script.id, URL.createObjectURL(script.image));
  return urls.get(script.id);
}

function toast(msg, ms = 3200) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- badges ----------
function sourceBadge(src) {
  if (src === "ON_DEVICE") return `<span class="badge dev" title="inferenceSource = ON_DEVICE">🔒 On this laptop</span>`;
  if (src === "IN_CLOUD") return `<span class="badge cloud" title="inferenceSource = IN_CLOUD">☁ Cloud</span>`;
  if (src === "LOCAL") return `<span class="badge mut">⚙ Local rules</span>`;
  return "";
}

function deviceChip() {
  if (MOCK) return `<span class="chip warn">On-device: MOCK model</span>`;
  const d = S.device;
  if (d === "available") return `<span class="chip ok">🔒 Gemini Nano ready</span>`;
  if (d === "downloading" && S.deviceProgress != null) return `<span class="chip warn">Gemini Nano downloading ${Math.round(S.deviceProgress * 100)}%</span>`;
  if (d === "downloadable" || d === "downloading") return `<button class="chip warn btnchip" data-act="init-device">⬇ Get Gemini Nano (one-time download)</button>`;
  if (d === "checking") return `<span class="chip mut">Checking Gemini Nano…</span>`;
  return `<span class="chip bad" title="Needs desktop Chrome 139+ with chrome://flags/#prompt-api-for-gemini-nano-multimodal-input enabled">No Gemini Nano in this browser</span>`;
}
function cloudChip() {
  if (!cloudConfigured) return `<span class="chip mut" title="Set VITE_FIREBASE_* to connect a Firebase project">☁ Cloud: not set up (on-device only)</span>`;
  if (!S.online) return `<span class="chip warn">☁ Cloud: offline</span>`;
  return `<span class="chip ok" title="Firebase AI Logic · ${esc(settings.cloud_model)}">☁ Gemini cloud ready</span>`;
}
function lockChip() {
  const dis = cloudConfigured ? "" : "disabled";
  return S.privacyLock
    ? `<button class="chip lock on" data-act="toggle-lock" ${dis} title="Marking runs ONLY_ON_DEVICE. Click to allow cloud fallback.">🔒 Privacy lock on: scripts never leave this laptop</button>`
    : `<button class="chip lock off" data-act="toggle-lock" title="Marking runs PREFER_ON_DEVICE and may fall back to the cloud. Click to lock.">☁ Cloud fallback allowed for marking</button>`;
}

function renderStatus() {
  $("#status").innerHTML = deviceChip() + cloudChip() + lockChip();
}

function renderFoot() {
  const marked = S.scripts.filter((s) => s.result);
  const onDev = marked.filter((s) => s.result.source === "ON_DEVICE").length;
  const cloud = marked.length - onDev;
  const bytes = marked.reduce((a, s) => a + (s.result.bytesUploaded || 0), 0);
  $("#foot").innerHTML = S.test
    ? `<span><b>${onDev}</b> marked on this laptop</span><span><b>${cloud}</b> marked in cloud</span><span><b>${(bytes / 1024).toFixed(0)} KB</b> of student work uploaded</span><span class="muted">Data stays in this browser (IndexedDB).</span>`
    : `<span class="muted">RedBiro keeps everything in this browser. Built with Firebase AI Logic hybrid inference.</span>`;
}

// ---------- sidebar ----------
function renderSide() {
  const items = S.tests.map((t) => `
    <button class="test-item ${S.test && S.test.id === t.id ? "active" : ""}" data-act="open-test" data-id="${t.id}">
      <b>${esc(t.title || "Untitled test")}</b><small>${esc(t.className || "")} · max ${t.max}</small>
    </button>`).join("");
  $("#side").innerHTML = `
    <button class="primary wide" data-act="new-test">+ New test</button>
    <button class="ghost wide" data-act="demo">Try the demo class</button>
    <div class="test-list">${items || `<p class="muted small">No tests yet.</p>`}</div>`;
}

// ---------- content ----------
const TABS = [["rubric", "1 · Rubric"], ["scripts", "2 · Scripts"], ["review", "3 · Review"], ["report", "4 · Class report"]];

function renderContent() {
  const c = $("#content");
  if (!S.test) {
    c.innerHTML = welcome();
    return;
  }
  const marked = S.scripts.filter((s) => s.result).length;
  const counts = { scripts: S.scripts.length, review: marked, report: marked };
  c.innerHTML = `
    <nav class="tabs">${TABS.map(([k, l]) => `<button class="tab ${S.tab === k ? "active" : ""}" data-act="tab" data-tab="${k}">${l}${counts[k] != null ? ` <span class="count">${counts[k]}</span>` : ""}</button>`).join("")}
      <span class="spacer"></span><button class="ghost small" data-act="delete-test" title="Delete this test and its scripts">Delete test</button></nav>
    ${S.error ? `<div class="alert">${S.error}<button class="x" data-act="dismiss-error" aria-label="Dismiss">×</button></div>` : ""}
    <div class="pane">${{ rubric: rubricPane, scripts: scriptsPane, review: reviewPane, report: reportPane }[S.tab]()}</div>`;
}

function welcome() {
  return `<div class="welcome">
    <h1>Mark a whole class of handwritten scripts, offline, on your laptop.</h1>
    <p>Photograph each answer. <b>Gemini Nano</b> reads the handwriting and ticks each point of your rubric <b>on this laptop</b>, so pupils' work never leaves it.
    <b>Gemini in the cloud</b> is used only twice per test: to turn your marking guide into one-point checks, and to turn <b>anonymised class totals</b> into a re-teach plan.</p>
    <div class="row"><button class="primary" data-act="demo">Try the demo class (8 synthetic scripts)</button><button data-act="new-test">Start my own test</button></div>
    <div class="how">
      <div><span class="badge cloud">☁ Cloud</span><b>1. Rubric</b><p>Question + model answer → checks worth 1 mark each, adding up to the max.</p></div>
      <div><span class="badge dev">🔒 On this laptop</span><b>2. Mark</b><p>Nano reads each photo, then ticks every check yes/no. RedBiro adds up the marks.</p></div>
      <div><span class="badge mut">👩🏾‍🏫 You</span><b>3. Review</b><p>Flip any tick. Low-confidence scripts are flagged for you.</p></div>
      <div><span class="badge cloud">☁ Cloud</span><b>4. Re-teach</b><p>Only per-check counts are sent. You see the exact payload first.</p></div>
    </div>
  </div>`;
}

function sumLine(t) {
  const sum = criteriaSum(t.criteria);
  if (!t.criteria.length) return `<span class="muted">No checks yet. Build them with Gemini, split locally, or type them.</span>`;
  return sum === t.max
    ? `<span class="okText">✓ ${t.criteria.length} checks · ${sum} of ${t.max} marks. Ready to mark.</span>`
    : `<span class="warnText">Checks add up to ${sum}, but the max mark is ${t.max}. Edit them so they match.</span>`;
}

function rubricPane() {
  const t = S.test;
  const busy = S.busy && S.busy.kind === "rubric";
  return `
  <div class="grid2">
    <div class="card">
      <h2>The question</h2>
      <label>Test title<input data-field="title" value="${esc(t.title)}" placeholder="e.g. Basic Science CA 2" /></label>
      <label>Class<input data-field="className" value="${esc(t.className)}" placeholder="e.g. JSS2 B" /></label>
      <label>Question<textarea data-field="question" rows="3" placeholder="Name the three states of matter…">${esc(t.question)}</textarea></label>
      <label>Model answer / marking guide<textarea data-field="guide" rows="6" placeholder="1 mark for each…">${esc(t.guide)}</textarea></label>
      <div class="row">
        <label class="narrow">Max mark<input type="number" min="1" max="50" data-field="max" value="${t.max}" /></label>
        <label class="grow">Question paper or marking scheme (optional, photo or PDF)<input type="file" accept="image/png,image/jpeg,application/pdf" data-act="attach" /></label>
      </div>
      <p class="hint">Only the question and marking guide go to the cloud. No student work is involved at this step.</p>
    </div>
    <div class="card">
      <h2>One-point checks ${S.rubricSource ? sourceBadge(S.rubricSource) : ""}</h2>
      <div class="row">
        <button class="primary" data-act="build-rubric" ${busy ? "disabled" : ""}>${busy ? "Building…" : "✨ Build checks with Gemini"}</button>
        <button data-act="split-local" ${busy ? "disabled" : ""}>Split locally (offline)</button>
      </div>
      <ol class="checks-edit">
        ${t.criteria.map((c, i) => `<li>
          <input class="desc" data-crit="desc" data-i="${i}" value="${esc(c.description)}" aria-label="Check ${i + 1}" />
          <input class="pts" type="number" min="1" max="10" data-crit="pts" data-i="${i}" value="${c.points}" aria-label="Points" />
          <button class="ghost x" data-act="del-check" data-i="${i}" aria-label="Remove check">×</button></li>`).join("")}
      </ol>
      <button class="ghost small" data-act="add-check">+ Add check</button>
      <p id="sumLine">${sumLine(t)}</p>
      <div class="row end"><button class="primary" id="nextBtn" data-act="tab" data-tab="scripts" ${criteriaReady(t.criteria, t.max) ? "" : "disabled"}>Next: add scripts →</button></div>
    </div>
  </div>`;
}

function statusOf(s) {
  if (S.busy && S.busy.current === s.id) return `<span class="st busy">Marking…</span>`;
  if (s.error) return `<span class="st bad" title="${esc(s.error)}">Failed</span>`;
  if (!s.result) return `<span class="st mut">Not marked</span>`;
  const stale = s.result.rubricVersion !== S.test.rubricVersion;
  return `<span class="st ok">${s.result.total}/${S.test.max}</span>${stale ? `<span class="st warn" title="The rubric changed after this was marked">re-tick</span>` : ""}${sourceBadge(s.result.source)}`;
}

function progressBox() {
  const b = S.busy;
  if (!b || b.kind !== "mark") return "";
  const secs = ((performance.now() - b.startedAt) / 1000).toFixed(0);
  const avg = b.doneMs && b.done ? ` · ${(b.doneMs / b.done / 1000).toFixed(0)} s per script so far` : "";
  return `<div class="progress card">
    <div><b>Marking ${Math.min(b.done + 1, b.total)} of ${b.total}</b> · ${esc(b.label || "")} · <span id="tick">${secs}</span> s on this script${avg}</div>
    <div class="bar"><span style="width:${(100 * b.done) / b.total}%"></span></div>
    <button class="ghost small" data-act="stop">Stop after this script</button>
  </div>`;
}

function scriptsPane() {
  const t = S.test;
  const unmarked = S.scripts.filter((s) => !s.result || s.result.rubricVersion !== t.rubricVersion).length;
  const busy = !!S.busy;
  return `
  ${progressBox()}
  <div class="card">
    <div class="row">
      <label class="drop grow">
        <input type="file" accept="image/png,image/jpeg" multiple data-act="add-files" />
        <span><b>Add script photos</b> · drop or choose files (one answer per photo, cropped, well lit)</span>
      </label>
      <button data-act="camera">📷 Use camera</button>
      <button class="ghost" data-act="load-samples">Load 8 synthetic samples</button>
    </div>
    <div class="row">
      <button class="primary big" data-act="mark" ${busy || !unmarked || !criteriaReady(t.criteria, t.max) ? "disabled" : ""}>Mark ${unmarked} script${unmarked === 1 ? "" : "s"} ${S.privacyLock ? "on this laptop 🔒" : "(on-device first)"}</button>
      <button data-act="remark-all" ${busy || !S.scripts.some((s) => s.result) ? "disabled" : ""}>Re-mark all</button>
      ${criteriaReady(t.criteria, t.max) ? "" : `<span class="warnText">Finish the rubric first.</span>`}
    </div>
    <p class="hint">Nano first transcribes the photo, then ticks every check against that text. On a CPU-only laptop each script can take one to two minutes. The timer counts only marking time. Re-mark reuses the transcription unless you press Re-read photo.</p>
  </div>
  <div class="thumbs">
    ${S.scripts.map((s) => `<div class="thumb">
      <img src="${imgURL(s)}" alt="Script ${esc(s.label)}" data-act="zoom" data-id="${s.id}" loading="lazy" />
      <input data-label="${s.id}" value="${esc(s.label)}" aria-label="Script label" />
      <div class="row tight">${statusOf(s)}<span class="spacer"></span><button class="ghost x" data-act="del-script" data-id="${s.id}" aria-label="Remove script" ${busy ? "disabled" : ""}>×</button></div>
    </div>`).join("") || `<p class="muted">No scripts yet.</p>`}
  </div>`;
}

function reviewCard(s) {
  const r = s.result;
  const t = S.test;
  const changed = r.checks.some((c) => c.overridden);
  const conf = r.confidence != null ? `${Math.round(r.confidence * 100)}% sure` : "";
  return `<article class="review card ${r.review && !r.reviewed ? "flag" : ""}" id="r-${s.id}">
    <img src="${imgURL(s)}" alt="Script ${esc(s.label)}" data-act="zoom" data-id="${s.id}" />
    <div class="rv">
      <header><h3>${esc(s.label)}</h3><span class="total">${r.total}<small>/${t.max}</small></span></header>
      <div class="row tight">${sourceBadge(r.source)}${conf ? `<span class="badge mut">${conf}</span>` : ""}
        ${r.review && !r.reviewed ? `<span class="badge warn">Needs your check</span>` : ""}${changed ? `<span class="badge you">Teacher changed</span>` : ""}${r.reviewed ? `<span class="badge ok">Checked</span>` : ""}
        ${r.rubricVersion !== t.rubricVersion ? `<span class="badge warn">Rubric changed: re-mark</span>` : ""}
        <span class="badge mut">${(r.ms / 1000).toFixed(1)} s</span></div>
      <ul class="ticks">${r.checks.map((c) => `<li><button class="tickbtn ${c.met ? "met" : "miss"}" data-act="flip" data-id="${s.id}" data-check="${esc(c.id)}" title="Click to change">${c.met ? "✓" : "✗"}</button>
        <div><span>${esc(c.description)}${c.points > 1 ? ` (${c.points})` : ""}</span>${c.overridden ? ` <em class="you">changed by you</em>` : ""}${c.inconsistent ? ` <em class="you">reason does not match the tick</em>` : ""}<small>${esc(c.evidence)}</small></div></li>`).join("")}</ul>
      ${r.misconception ? `<p class="misc">Main mistake: ${esc(r.misconception)}</p>` : ""}
      <div class="readback"><h4>What Gemini Nano read</h4><pre>${esc(r.transcription || "(no transcription)")}</pre></div>
      <div class="row">
        <button class="small" data-act="reviewed" data-id="${s.id}">${r.reviewed ? "✓ Checked" : "Looks right"}</button>
        <button class="ghost small" data-act="reread" data-id="${s.id}" ${S.busy ? "disabled" : ""}>Re-read photo</button>
      </div>
    </div>
  </article>`;
}

function reviewPane() {
  const marked = S.scripts.filter((s) => s.result);
  if (!marked.length) return `<div class="card"><p class="muted">Nothing marked yet. Add scripts and press Mark.</p></div>`;
  const flagged = marked.filter((s) => s.result.review && !s.result.reviewed);
  const list = S.filter === "flag" ? flagged : S.filter === "changed" ? marked.filter((s) => s.result.checks.some((c) => c.overridden)) : marked;
  return `${progressBox()}
  <div class="row filters">
    <button class="${S.filter === "all" ? "active" : ""}" data-act="filter" data-f="all">All ${marked.length}</button>
    <button class="${S.filter === "flag" ? "active" : ""}" data-act="filter" data-f="flag">Needs your check ${flagged.length}</button>
    <button class="${S.filter === "changed" ? "active" : ""}" data-act="filter" data-f="changed">Changed by you</button>
    <span class="spacer"></span><span class="hint">Click ✓ / ✗ to override a tick. The total updates itself.</span>
  </div>
  ${list.map(reviewCard).join("") || `<p class="muted">Nothing here.</p>`}`;
}

function reportPane() {
  const t = S.test;
  const marked = S.scripts.filter((s) => s.result);
  if (!marked.length) return `<div class="card"><p class="muted">Mark some scripts first.</p></div>`;
  const st = classStats(t, marked);
  const payload = anonymisedPayload(t, st, { includeMisconceptions: S.includeTags });
  const maxBar = Math.max(1, ...st.distribution);
  const busy = S.busy && S.busy.kind === "report";
  const rep = t.report;
  return `
  <div class="tiles">
    <div class="tile"><b>${st.n}</b><span>scripts marked</span></div>
    <div class="tile"><b>${st.mean.toFixed(1)}</b><span>mean of ${t.max}</span></div>
    <div class="tile"><b>${st.median}</b><span>median</span></div>
    <div class="tile"><b>${marked.filter((s) => s.result.review && !s.result.reviewed).length}</b><span>still need your check</span></div>
  </div>
  <div class="grid2">
    <div class="card"><h2>Mark distribution</h2>
      <div class="dist">${st.distribution.map((c, m) => `<div class="col"><span class="v">${c || ""}</span><span class="b" style="height:${(100 * c) / maxBar}%"></span><span class="m">${m}</span></div>`).join("")}</div>
      <h2>Each check, across the class</h2>
      <ul class="pc">${[...st.perCheck].sort((a, b) => a.pctMet - b.pctMet).map((c) => `<li><span>${esc(c.description)}</span><span class="bar"><span style="width:${c.pctMet}%"></span></span><b>${c.met}/${st.n}</b></li>`).join("")}</ul>
      ${st.misconceptions.length ? `<h2>Mistakes Nano noticed</h2><ul class="tags">${st.misconceptions.map((m) => `<li>${esc(m.tag)} <b>×${m.count}</b></li>`).join("")}</ul>` : ""}
      <div class="row"><button data-act="csv">⬇ Export marks (CSV)</button></div>
    </div>
    <div class="card"><h2>Re-teach report ${rep ? sourceBadge(rep.source) : ""}</h2>
      <p class="hint">This is <b>everything</b> that leaves this laptop for the report. No names, photos or transcriptions.</p>
      <label class="check"><input type="checkbox" data-act="tags" ${S.includeTags ? "checked" : ""} /> Include anonymised mistake tags</label>
      <pre class="payload">${esc(JSON.stringify(payload, null, 2))}</pre>
      <button class="primary" data-act="report" ${busy ? "disabled" : ""}>${busy ? "Writing…" : cloudConfigured ? "✨ Write re-teach report with Gemini" : "✨ Write re-teach report (on this laptop)"}</button>
      ${rep ? renderReport(rep) : ""}
    </div>
  </div>`;
}

function renderReport(rep) {
  const r = rep.report || {};
  return `<div class="report">
    <p class="headline">${esc(r.headline)}</p>
    <h3>Common mistakes</h3>
    <ul>${(r.common_mistakes || []).map((m) => `<li><b>${esc(m.mistake)}</b> <span class="muted">(${esc(m.share)})</span><br/>${esc(m.reteach)}</li>`).join("")}</ul>
    <h3>10-minute re-teach</h3><ol>${(r.reteach_plan || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <h3>Practice questions</h3><ol>${(r.practice_questions || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <p class="hint">Written ${new Date(rep.at).toLocaleString()} · ${(rep.ms / 1000).toFixed(1)} s</p>
  </div>`;
}

function render() {
  renderStatus();
  renderSide();
  renderContent();
  renderFoot();
}

// ---------- persistence ----------
let saveT;
function saveTestSoon() {
  clearTimeout(saveT);
  const t = S.test;
  saveT = setTimeout(() => store.putTest(t), 300);
}

function newTest(over = {}) {
  return { id: uid("t_"), title: "", className: "", question: "", guide: "", max: 6, criteria: [], rubricVersion: 1, report: null, createdAt: Date.now(), ...over };
}

async function openTest(id) {
  S.test = S.tests.find((t) => t.id === id) || null;
  S.scripts = S.test ? await store.scriptsFor(id) : [];
  S.rubricSource = S.test && S.test.rubricSource;
  S.error = null;
  localStorage.setItem("redbiro.lastTest", id || "");
  render();
}

async function refreshTests() {
  S.tests = await store.allTests();
}

function bumpRubric() {
  S.test.rubricVersion = (S.test.rubricVersion || 1) + 1;
  S.test.report = null;
}

// ---------- images ----------
function loadImg(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Could not read that image"));
    i.src = src;
  });
}
async function downscale(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImg(url);
    const s = Math.min(1, LONG_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * s);
    const h = Math.round(img.naturalHeight * s);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function addImage(blob, fileName) {
  const image = await downscale(blob);
  const base = String(fileName || "photo").replace(/\.[a-z0-9]+$/i, "");
  const s = { id: uid("s_"), testId: S.test.id, order: Date.now() + S.scripts.length, label: base, fileName: base, image, result: null };
  await store.putScript(s);
  S.scripts.push(s);
}

async function loadSamples() {
  const meta = await (await fetch("/samples/samples.json")).json();
  for (const s of meta.scripts) {
    const blob = await (await fetch(`/samples/${s.file}`)).blob();
    await addImage(blob, s.file);
  }
  return meta;
}

// ---------- actions ----------
async function startDemo() {
  const meta = await (await fetch("/samples/samples.json")).json();
  const t = newTest({
    title: "States of matter (demo)",
    className: "JSS1 demo · synthetic scripts",
    question: meta.question,
    guide: meta.guide,
    max: meta.max,
    criteria: normalizeCriteria(meta.checks.map((d) => ({ description: d, points: 1 }))),
    rubricSource: "LOCAL",
  });
  await store.putTest(t);
  await refreshTests();
  S.tab = "rubric";
  await openTest(t.id);
  await loadSamples();
  toast("Demo loaded: 8 synthetic scripts. The checks were pre-filled; press “Build checks with Gemini” to rebuild them.");
  render();
}

async function buildRubricAction() {
  const t = S.test;
  if (!t.question.trim() && !t.guide.trim() && !S.attachment) return toast("Type the question and marking guide first.");
  S.busy = { kind: "rubric" };
  S.error = null;
  render();
  try {
    const r = await engine.buildRubric(t, S.attachment);
    if (!r.criteria.length) throw new Error("Gemini returned no checks. Try again or split locally.");
    t.criteria = r.criteria;
    t.rubricSource = r.source;
    S.rubricSource = r.source;
    bumpRubric();
    if (criteriaSum(t.criteria) !== t.max) toast(`Gemini's checks add up to ${criteriaSum(t.criteria)}, not ${t.max}. Please adjust.`, 5000);
  } catch (e) {
    S.error = `Could not build the rubric: ${esc(friendly(e))}. You can split it locally or type checks yourself.`;
  } finally {
    S.busy = null;
    saveTestSoon();
    render();
  }
}

function friendly(e) {
  const m = String((e && e.message) || e);
  if (e && e.name === "NoDeviceModel") return m;
  if (/app-check|appCheck|App Check/i.test(m)) return "App Check rejected the request (register a debug token or reCAPTCHA key)";
  if (/Failed to fetch|NetworkError|fetch-error/i.test(m)) return "no internet connection";
  if (/ONLY_ON_DEVICE/.test(m)) return "Gemini Nano is not ready on this laptop yet";
  return m.slice(0, 220);
}

async function markQueue(list, opts = {}) {
  if (S.busy) return;
  const t = S.test;
  if (!criteriaReady(t.criteria, t.max)) return toast("Finish the rubric first: checks must add up to the max mark.");
  S.busy = { kind: "mark", total: list.length, done: 0, doneMs: 0, startedAt: performance.now(), current: null, label: "" };
  S.stop = false;
  S.error = null;
  const timer = setInterval(() => {
    const el = $("#tick");
    if (el && S.busy) el.textContent = ((performance.now() - S.busy.startedAt) / 1000).toFixed(0);
  }, 1000);
  try {
    for (const s of list) {
      if (S.stop) break;
      S.busy.current = s.id;
      S.busy.label = s.label;
      S.busy.startedAt = performance.now();
      s.error = null;
      render();
      try {
        self.__redbiroMockHint = s.fileName;
        const reuse = opts.reread ? null : s.result;
        const r = await engine.markScript(t, { ...s, result: reuse }, { privacyLock: S.privacyLock, reread: !!opts.reread });
        r.rubricVersion = t.rubricVersion;
        r.review = needsReview(r, settings.review_threshold);
        r.reviewed = false;
        s.result = r;
        S.busy.doneMs += r.ms;
      } catch (e) {
        s.error = friendly(e);
        console.error("[RedBiro] marking failed", e);
        if (e && e.name === "NoDeviceModel") {
          S.error = esc(friendly(e)) + (cloudConfigured ? " Turn off the privacy lock to allow cloud marking, or use Chrome with Gemini Nano." : " Use desktop Chrome 139+ with Gemini Nano enabled (see README).");
          await store.putScript(s);
          break;
        }
      }
      await store.putScript(s);
      S.busy.done++;
    }
  } finally {
    clearInterval(timer);
    const n = S.busy.done;
    S.busy = null;
    t.report = null;
    saveTestSoon();
    render();
    if (n) toast(`Marked ${n} script${n === 1 ? "" : "s"}.`);
  }
}

async function openCamera() {
  const wrap = document.createElement("div");
  wrap.className = "cam";
  wrap.innerHTML = `<div class="card"><video autoplay playsinline muted></video><div class="row"><button class="primary" data-c="snap">Capture script</button><button data-c="close">Done</button><span class="muted small" data-c="n"></span></div></div>`;
  document.body.appendChild(wrap);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } } });
  } catch (e) {
    wrap.remove();
    return toast("Camera not available: " + friendly(e));
  }
  const v = wrap.querySelector("video");
  v.srcObject = stream;
  let n = 0;
  wrap.addEventListener("click", async (ev) => {
    const c = ev.target.dataset.c;
    if (c === "snap") {
      const cv = document.createElement("canvas");
      cv.width = v.videoWidth;
      cv.height = v.videoHeight;
      cv.getContext("2d").drawImage(v, 0, 0);
      const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.92));
      n++;
      await addImage(blob, `Camera ${S.scripts.length + 1}`);
      wrap.querySelector("[data-c=n]").textContent = `${n} captured`;
    } else if (c === "close") {
      stream.getTracks().forEach((tr) => tr.stop());
      wrap.remove();
      render();
    }
  });
}

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (el.type === "file" || el.type === "checkbox") return; // handled on change
  const t = S.test;
  switch (act) {
    case "new-test": {
      const nt = newTest({ title: "New test" });
      await store.putTest(nt);
      await refreshTests();
      S.tab = "rubric";
      await openTest(nt.id);
      break;
    }
    case "demo": await startDemo(); break;
    case "open-test": S.tab = "rubric"; await openTest(el.dataset.id); break;
    case "delete-test":
      if (confirm("Delete this test, its photos and marks from this browser?")) {
        await store.deleteTest(t.id);
        await refreshTests();
        await openTest(S.tests[0] ? S.tests[0].id : null);
      }
      break;
    case "tab": S.tab = el.dataset.tab; render(); break;
    case "dismiss-error": S.error = null; render(); break;
    case "toggle-lock":
      S.privacyLock = !S.privacyLock;
      localStorage.setItem("redbiro.privacyLock", S.privacyLock ? "on" : "off");
      toast(S.privacyLock ? "Privacy lock on: marking runs only on this laptop." : "Cloud fallback allowed: if Nano is unavailable, script photos may be sent to Gemini in the cloud.", 4500);
      render();
      break;
    case "init-device": {
      S.device = "downloading";
      S.deviceProgress = 0;
      renderStatus();
      try {
        await engine.initializeDevice((p) => { S.deviceProgress = p; renderStatus(); });
        S.device = await engine.deviceAvailability();
      } catch (e) {
        toast("Could not start Gemini Nano: " + friendly(e), 6000);
        S.device = await engine.deviceAvailability();
      }
      S.deviceProgress = null;
      renderStatus();
      break;
    }
    case "build-rubric": await buildRubricAction(); break;
    case "split-local": {
      const list = parseRubricLocal(t.guide);
      if (!list.length) { toast("Couldn't split that guide locally. Try “1 mark for each …” lines, or type checks."); break; }
      t.criteria = list;
      t.rubricSource = "LOCAL";
      S.rubricSource = "LOCAL";
      bumpRubric();
      saveTestSoon();
      render();
      break;
    }
    case "add-check": t.criteria.push({ id: slug("check-" + (t.criteria.length + 1) + "-" + Date.now().toString(36)), description: "", points: 1 }); bumpRubric(); saveTestSoon(); render(); break;
    case "del-check": t.criteria.splice(Number(el.dataset.i), 1); bumpRubric(); saveTestSoon(); render(); break;
    case "load-samples": await loadSamples(); render(); break;
    case "camera": await openCamera(); break;
    case "mark": await markQueue(S.scripts.filter((s) => !s.result || s.result.rubricVersion !== t.rubricVersion)); break;
    case "remark-all": await markQueue([...S.scripts]); break;
    case "stop": S.stop = true; toast("Stopping after this script…"); break;
    case "del-script": {
      const id = el.dataset.id;
      await store.deleteScript(id);
      S.scripts = S.scripts.filter((s) => s.id !== id);
      render();
      break;
    }
    case "zoom": {
      const s = S.scripts.find((x) => x.id === el.dataset.id);
      const z = $("#zoom");
      z.querySelector("img").src = imgURL(s);
      z.hidden = false;
      break;
    }
    case "filter": S.filter = el.dataset.f; render(); break;
    case "flip": {
      const s = S.scripts.find((x) => x.id === el.dataset.id);
      s.result.checks = toggleCheck(s.result.checks, el.dataset.check);
      s.result.total = totalOf(s.result.checks, t.max);
      s.result.reviewed = true;
      t.report = null;
      await store.putScript(s);
      saveTestSoon();
      render();
      break;
    }
    case "reviewed": {
      const s = S.scripts.find((x) => x.id === el.dataset.id);
      s.result.reviewed = !s.result.reviewed;
      await store.putScript(s);
      render();
      break;
    }
    case "reread": {
      const s = S.scripts.find((x) => x.id === el.dataset.id);
      await markQueue([s], { reread: true });
      break;
    }
    case "report": {
      const marked = S.scripts.filter((s) => s.result);
      const payload = anonymisedPayload(t, classStats(t, marked), { includeMisconceptions: S.includeTags });
      S.busy = { kind: "report" };
      S.error = null;
      render();
      try {
        t.report = await engine.reteachReport(payload);
      } catch (e) {
        S.error = "Could not write the report: " + esc(friendly(e));
      } finally {
        S.busy = null;
        saveTestSoon();
        render();
      }
      break;
    }
    case "csv": download(`${slug(t.title || "redbiro")}-marks.csv`, csvFor(t, S.scripts), "text/csv"); break;
    default: break;
  }
});

$("#zoom").addEventListener("click", () => { $("#zoom").hidden = true; });

// Update only the bits that depend on the rubric, so typing never re-renders (and steals focus or clicks).
function updateRubricMeta() {
  const t = S.test;
  const sl = $("#sumLine");
  if (sl) sl.innerHTML = sumLine(t);
  const nb = $("#nextBtn");
  if (nb) nb.disabled = !criteriaReady(t.criteria, t.max);
}

document.addEventListener("input", (ev) => {
  const el = ev.target;
  const t = S.test;
  if (!t) return;
  if (el.dataset.field) {
    const f = el.dataset.field;
    if (f === "max") {
      t.max = Math.max(1, Math.min(50, parseInt(el.value, 10) || 1));
      bumpRubric();
    } else {
      t[f] = el.value;
      if (f === "guide" || f === "question") t.report = null;
    }
    saveTestSoon();
    if (f === "title" || f === "className") renderSide();
    updateRubricMeta();
  } else if (el.dataset.crit) {
    const c = t.criteria[Number(el.dataset.i)];
    if (!c) return;
    if (el.dataset.crit === "desc") c.description = el.value;
    else c.points = Math.max(1, parseInt(el.value, 10) || 1);
    bumpRubric();
    saveTestSoon();
    updateRubricMeta();
  } else if (el.dataset.label) {
    const s = S.scripts.find((x) => x.id === el.dataset.label);
    if (s) { s.label = el.value; store.putScript(s); }
  }
});

document.addEventListener("change", async (ev) => {
  const el = ev.target;
  if (el.dataset.act === "add-files") {
    for (const f of el.files) {
      try { await addImage(f, f.name); } catch (e) { toast(`${f.name}: ${friendly(e)}`); }
    }
    render();
  } else if (el.dataset.act === "attach") {
    S.attachment = el.files[0] || null;
  } else if (el.dataset.act === "tags") {
    S.includeTags = el.checked;
    render();
  }
});

// Drag and drop onto the scripts pane.
document.addEventListener("dragover", (e) => { if (S.test && S.tab === "scripts") e.preventDefault(); });
document.addEventListener("drop", async (e) => {
  if (!S.test || S.tab !== "scripts") return;
  e.preventDefault();
  for (const f of e.dataTransfer.files) if (/^image\/(png|jpeg)$/.test(f.type)) await addImage(f, f.name);
  render();
});

window.addEventListener("online", () => { S.online = true; renderStatus(); });
window.addEventListener("offline", () => { S.online = false; renderStatus(); });

// ---------- boot ----------
async function boot() {
  if (MOCK) $("#mockBanner").hidden = false;
  await refreshTests();
  const last = localStorage.getItem("redbiro.lastTest");
  await openTest(S.tests.find((t) => t.id === last) ? last : S.tests[0] ? S.tests[0].id : null);
  S.device = await engine.deviceAvailability();
  renderStatus();
  loadRemoteConfig().then(renderStatus);
  if (import.meta.env.PROD && "serviceWorker" in navigator && !MOCK) navigator.serviceWorker.register("/sw.js").catch(() => {});
}
boot();
