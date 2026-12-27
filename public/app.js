import { WavRecorder, blobToBase64 } from "/audio.js";

const STORAGE_KEY_HISTORY = "panna_history_v1";
const STORAGE_KEY_DECK = "panna_deck_v1";
const STORAGE_KEY_SAMPLE = "panna_sample_shelf_v1";
const STORAGE_KEY_PASSAGES = "panna_passage_snapshots_v1";
const STORAGE_KEY_THEME = "panna_theme_v1";

const SPINE_COLORS = [
  "spine-indigo",
  "spine-terracotta",
  "spine-sage",
  "spine-ochre",
  "spine-plum",
  "spine-teal"
];


const SPINE_LANG_LABELS = {
  "en-IN": "EN · ENGLISH",
  "hi-IN": "HI · हिन्दी",
  "bn-IN": "BN · বাংলা",
  "ta-IN": "TA · தமிழ்",
  "te-IN": "TE · తెలుగు",
  "kn-IN": "KN · ಕನ್ನಡ",
  "ml-IN": "ML · മലയാളം",
  "mr-IN": "MR · मराठी",
  "gu-IN": "GU · ગુજરાતી",
  "pa-IN": "PA · ਪੰਜਾਬੀ",
  "od-IN": "OD · ଓଡ଼ିଆ"
};

function spineLangLabel(code) {
  return SPINE_LANG_LABELS[code] || `${getShortLang(code)}`;
}

const SCRIPT_PREVIEW_LINES = {
  "en-IN": "Read the page, close it, and tell me what stayed with you.",
  "hi-IN": "पन्ना पढ़िए, उसे बंद कीजिए, और बताइए कि क्या याद रहा।",
  "bn-IN": "পাতাটি পড়ুন, বন্ধ করুন, আর বলুন কী মনে রইল।",
  "ta-IN": "பக்கத்தைப் படியுங்கள், மூடுங்கள், நினைவில் நின்றதைச் சொல்லுங்கள்.",
  "te-IN": "పేజీ చదవండి, మూసివేయండి, గుర్తున్నది చెప్పండి.",
  "kn-IN": "ಪುಟ ಓದಿ, ಮುಚ್ಚಿ, ನೆನಪಿನಲ್ಲಿ ಉಳಿದದ್ದನ್ನು ಹೇಳಿ.",
  "ml-IN": "പേജ് വായിക്കൂ, അടയ്ക്കൂ, ഓർമ്മയിൽ നിന്നത് പറയൂ.",
  "mr-IN": "पान वाचा, ते बंद करा, आणि काय लक्षात राहिले ते सांगा.",
  "gu-IN": "પાનું વાંચો, બંધ કરો, અને શું યાદ રહ્યું તે કહો.",
  "pa-IN": "ਪੰਨਾ ਪੜ੍ਹੋ, ਬੰਦ ਕਰੋ, ਅਤੇ ਦੱਸੋ ਕੀ ਯਾਦ ਰਿਹਾ।",
  "od-IN": "ପୃଷ୍ଠା ପଢ଼ନ୍ତୁ, ବନ୍ଦ କରନ୍ତୁ, କଣ ମନେ ରହିଲା କୁହନ୍ତୁ।"
};

const RIBBON_CODES = ["hi-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN"];

const INDIC_SCRIPT_RE = /[\u0900-\u0D7F]/;

const FALLBACK_LANGUAGES = [
  { code: "en-IN", name: "English (Indian)", nativeName: "English", speaker: "shubh_en_audiobook" },
  { code: "hi-IN", name: "Hindi", nativeName: "हिन्दी", speaker: "roopa_hi_narration" },
  { code: "bn-IN", name: "Bengali", nativeName: "বাংলা", speaker: "roopa_bn_conversational" },
  { code: "ta-IN", name: "Tamil", nativeName: "தமிழ்", speaker: "gokul_ta_narration" },
  { code: "te-IN", name: "Telugu", nativeName: "తెలుగు", speaker: "kavitha_te_narration" },
  { code: "kn-IN", name: "Kannada", nativeName: "ಕನ್ನಡ", speaker: "chaitra_kn_narration" },
  { code: "ml-IN", name: "Malayalam", nativeName: "മലയാളം", speaker: "anagha_ml_companion" },
  { code: "mr-IN", name: "Marathi", nativeName: "मराठी", speaker: "mrunal_mr_narration" },
  { code: "gu-IN", name: "Gujarati", nativeName: "ગુજરાતી", speaker: "pooja_gu_conversational" },
  { code: "pa-IN", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", speaker: "harpreet_pa_narration" },
  { code: "od-IN", name: "Odia", nativeName: "ଓଡ଼ିଆ", speaker: "debasish_or_narration" }
];

const state = {
  languages: FALLBACK_LANGUAGES,
  passages: [],
  filterLang: "all",
  act: "read", // read | recall | mirror
  currentPassage: null,
  analysis: null,
  analysisBase: null,
  sessionLang: "en-IN",
  cardResult: null,
  cardResultBase: null,
  cardLang: "en-IN",
  cardIsSample: false,
  lastTtsKey: null,
  recorder: null,
  recordStartedAt: 0,
  recordInterval: null,
  typingPulse: 0,
  metrics: []
};

const $ = (id) => document.getElementById(id);
const prefersReducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function showToast(msg, isError = false, duration = 3500) {
  const el = $("statusToast");
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, duration);
}

function getLangInfo(code) {
  return state.languages.find((l) => l.code === code) || FALLBACK_LANGUAGES[0];
}

function getShortLang(code) {
  if (!code) return "EN";
  return code.split("-")[0].toUpperCase();
}

function populateLanguageSelects() {
  const selects = [
    { id: "globalLangSelect", compact: true },
    { id: "pasteLang", compact: false },
    { id: "docLang", compact: false },
    { id: "cardLangSelect", compact: true }
  ];
  for (const { id, compact } of selects) {
    const sel = $(id);
    if (!sel) continue;
    const prev = sel.value;
    sel.innerHTML = "";
    for (const lang of state.languages) {
      const opt = document.createElement("option");
      opt.value = lang.code;
      opt.textContent = compact
        ? `${lang.nativeName} (${getShortLang(lang.code)})`
        : `${lang.nativeName} - ${lang.name} (${lang.code})`;
      sel.append(opt);
    }
    if (prev && state.languages.some((l) => l.code === prev)) sel.value = prev;
  }
  updateSpeakerBadge(state.cardLang || state.sessionLang);
}

function updateSpeakerBadge(langCode) {
  const info = getLangInfo(langCode);
  const badge = $("cardSpeakerBadge");
  if (badge) badge.textContent = info.speaker || "bulbul:v4-flash";
}

function recordMetric(step, model, latencyMs, detail = "") {
  state.metrics.unshift({
    step,
    model,
    latencyMs,
    detail,
    at: new Date().toLocaleTimeString()
  });
  state.metrics = state.metrics.slice(0, 20);
  renderMetrics();
}

function renderMetrics() {
  const wrap = $("metricsTable");
  if (!wrap) return;
  if (state.metrics.length === 0) {
    wrap.textContent = "Run a live session step to inspect real latency per Sarvam model.";
    return;
  }
  wrap.innerHTML = "";
  for (const m of state.metrics) {
    const row = document.createElement("div");
    row.className = "metric-row";
    const left = document.createElement("span");
    left.textContent = `${m.step} (${m.model})`;
    const right = document.createElement("strong");
    right.textContent = `${m.latencyMs} ms${m.detail ? ` - ${m.detail}` : ""}`;
    row.append(left, right);
    wrap.append(row);
  }
}

async function apiPost(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Unexpected server response" }));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ---------- 3-Act Book Stage Controller ----------
function setAct(nextAct) {
  state.act = nextAct;
  document.body.dataset.act = nextAct;

  const isRecall = nextAct === "recall";
  const isMirror = nextAct === "mirror";

  const curtain = $("vellumCurtain");
  if (curtain) curtain.setAttribute("aria-hidden", isRecall ? "false" : "true");

  $("readTextWrap").hidden = isMirror;
  $("mirrorTextWrap").hidden = !isMirror;
  $("act1Actions").hidden = isMirror;
  $("mirrorDeck").hidden = !isMirror;
  $("analysisReady").hidden = isMirror || !state.analysis;
  $("mirrorSampleBadge").hidden = !(isMirror && state.cardIsSample);

  const steps = document.querySelectorAll(".act-step");
  const order = { read: 0, recall: 1, mirror: 2 };
  const cur = order[nextAct] ?? 0;
  steps.forEach((btn) => {
    const target = btn.dataset.actTarget;
    const idx = order[target] ?? 0;
    btn.classList.toggle("active", target === nextAct);
    btn.classList.toggle("done", idx < cur);
  });

  if (isRecall) {
    voiceOrb.start();
  } else {
    voiceOrb.stop();
  }

  if (isMirror) {
    requestAnimationFrame(() => {
      const wrap = $("bookWrapper");
      if (wrap && !prefersReducedMotion()) {
        const top = wrap.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      }
    });
  }
}

// ---------- Drawers & Modals ----------
let activeOverlay = null;

function openOverlay(id, triggerBtn) {
  closeAllOverlays();
  const el = $(id);
  if (!el) return;
  el.hidden = false;
  $("drawerScrim").hidden = false;
  activeOverlay = { id, triggerBtn };
  if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
  if (id === "shelfDrawer") renderDeckView();
  const closeBtn = el.querySelector("[data-close-drawer], [data-close-modal]");
  if (closeBtn) closeBtn.focus();
}

function closeAllOverlays() {
  for (const id of ["shelfDrawer", "stackDrawer", "pasteModal", "uploadModal"]) {
    const el = $(id);
    if (el) el.hidden = true;
  }
  $("drawerScrim").hidden = true;
  document.body.style.overflow = "";
  if (activeOverlay?.triggerBtn) {
    activeOverlay.triggerBtn.setAttribute("aria-expanded", "false");
    activeOverlay.triggerBtn.focus();
  }
  activeOverlay = null;
}

// ---------- Local Storage Reading Shelf & Streak ----------
function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function computeStreakDays(history) {
  if (!Array.isArray(history) || history.length === 0) return 0;
  const days = new Set(history.map((h) => new Date(h.at).toISOString().slice(0, 10)));
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 30; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (days.has(key)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else if (i === 0) {
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function renderWeekDots(history) {
  const wrap = $("weekDots");
  if (!wrap) return;
  wrap.innerHTML = "";
  const activeDays = new Set((history || []).map((h) => new Date(h.at).toISOString().slice(0, 10)));
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 6);
  for (let i = 0; i < 7; i++) {
    const key = cursor.toISOString().slice(0, 10);
    const dot = document.createElement("span");
    dot.className = "week-dot" + (activeDays.has(key) ? " active" : "");
    dot.title = key;
    wrap.append(dot);
    cursor.setDate(cursor.getDate() + 1);
  }
}

function updateShelfStats() {
  const history = loadJson(STORAGE_KEY_HISTORY, []);
  const deck = loadJson(STORAGE_KEY_DECK, []);
  const now = Date.now();
  const dueCount = deck.filter((c) => new Date(c.dueAt).getTime() <= now).length;
  const streak = computeStreakDays(history);
  const isSample = localStorage.getItem(STORAGE_KEY_SAMPLE) === "1";

  const pip = $("topStreakPip");
  if (pip) pip.textContent = `${streak}d`;
  const badge = $("dueBadge");
  if (badge) {
    badge.textContent = String(dueCount);
    badge.hidden = dueCount === 0;
  }
  const notice = $("deckSampleNotice");
  if (notice) notice.hidden = !isSample;
}

function loadSampleShelf() {
  const now = Date.now();
  const dayMs = 86400000;
  const sampleHistory = [
    { at: new Date(now).toISOString(), passageId: "hi-idgah", title: "ईदगाह (अंश)", language: "hi-IN", percent: 84, grade: "strong", recalled: 3, partial: 1, missed: 0, total: 4 },
    { at: new Date(now - dayMs).toISOString(), passageId: "en-gitanjali-35", title: "Gitanjali, Verse 35", language: "en-IN", percent: 72, grade: "solid", recalled: 2, partial: 1, missed: 1, total: 4 },
    { at: new Date(now - 2 * dayMs).toISOString(), passageId: "ta-tirukkural-1", title: "திருக்குறள், கடவுள் வாழ்த்து", language: "ta-IN", percent: 61, grade: "solid", recalled: 2, partial: 0, missed: 1, total: 3 }
  ];
  const sampleDeck = [
    { cardId: "hi-idgah:kp_3", passageId: "hi-idgah", passageTitle: "ईदगाह (अंश)", passageLanguage: "hi-IN", point: "Hamid buys an iron chimta so Amina's fingers do not burn on the tawa.", verdict: "missed", percent: 18, dueAt: new Date(now - 3600000).toISOString(), intervalDays: 1, reps: 0, ease: 2.5 },
    { cardId: "en-gitanjali-35:kp_2", passageId: "en-gitanjali-35", passageTitle: "Gitanjali, Verse 35", passageLanguage: "en-IN", point: "Clear stream of reason must not lose its way in dead habit.", verdict: "partial", percent: 56, dueAt: new Date(now + 2 * dayMs).toISOString(), intervalDays: 3, reps: 1, ease: 2.5 },
    { cardId: "ta-tirukkural-1:kp_1", passageId: "ta-tirukkural-1", passageTitle: "திருக்குறள், கடவுள் வாழ்த்து", passageLanguage: "ta-IN", point: "கற்றதன் பயன் மெய்யறிவுடையவனின் திருவடிகளை வணங்குவது.", verdict: "recalled", percent: 91, dueAt: new Date(now + 6 * dayMs).toISOString(), intervalDays: 7, reps: 2, ease: 2.6 }
  ];
  saveJson(STORAGE_KEY_HISTORY, sampleHistory);
  saveJson(STORAGE_KEY_DECK, sampleDeck);
  localStorage.setItem(STORAGE_KEY_SAMPLE, "1");
  updateShelfStats();
  renderDeckView();
  showToast("Loaded 3-day sample shelf (marked as Sample data).");
}

function clearLocalShelf() {
  localStorage.removeItem(STORAGE_KEY_HISTORY);
  localStorage.removeItem(STORAGE_KEY_DECK);
  localStorage.removeItem(STORAGE_KEY_SAMPLE);
  localStorage.removeItem(STORAGE_KEY_PASSAGES);
  updateShelfStats();
  renderDeckView();
  showToast("Local reading shelf cleared.");
}

function rememberPassageSnapshot(passage) {
  if (!passage || !passage.id || !passage.text) return;
  const snaps = loadJson(STORAGE_KEY_PASSAGES, {});
  snaps[passage.id] = {
    id: passage.id,
    title: passage.title,
    author: passage.author,
    language: passage.language,
    category: passage.category,
    readMinutes: passage.readMinutes,
    source: passage.source,
    year: passage.year,
    text: passage.text
  };
  const ids = Object.keys(snaps);
  if (ids.length > 40) delete snaps[ids[0]];
  saveJson(STORAGE_KEY_PASSAGES, snaps);
}

async function reopenShelfPassage(card) {
  closeAllOverlays();
  const known = state.passages.find((item) => item.id === card.passageId);
  if (known) {
    await openLibraryPassage(card.passageId);
    showToast("Page reopened for a spaced recheck. Close it and speak what you remember.");
    return;
  }
  const snaps = loadJson(STORAGE_KEY_PASSAGES, {});
  const snap = snaps[card.passageId];
  if (snap && snap.text) {
    loadPassageOntoDesk(snap);
    showToast("Saved page reopened for a spaced recheck. Close it and speak what you remember.");
    return;
  }
  showToast("This page is not stored on this device anymore. Open it again from the classics, paste, or scan.", true);
}

function saveSessionToLocal(result) {
  if (localStorage.getItem(STORAGE_KEY_SAMPLE) === "1") {
    localStorage.removeItem(STORAGE_KEY_SAMPLE);
    saveJson(STORAGE_KEY_HISTORY, []);
    saveJson(STORAGE_KEY_DECK, []);
  }
  rememberPassageSnapshot(state.currentPassage);
  const history = loadJson(STORAGE_KEY_HISTORY, []);
  history.unshift({
    at: new Date().toISOString(),
    passageId: state.currentPassage.id,
    title: state.currentPassage.title,
    language: state.currentPassage.language,
    percent: result.summary.overallPercent,
    grade: result.summary.grade,
    recalled: result.summary.recalledCount,
    partial: result.summary.partialCount,
    missed: result.summary.missedCount,
    total: result.summary.total
  });
  saveJson(STORAGE_KEY_HISTORY, history.slice(0, 40));

  const deck = loadJson(STORAGE_KEY_DECK, []);
  for (const item of result.items) {
    const cardId = `${state.currentPassage.id}:${item.id}`;
    const existingIdx = deck.findIndex((c) => c.cardId === cardId);
    const entry = {
      cardId,
      passageId: state.currentPassage.id,
      passageTitle: state.currentPassage.title,
      passageLanguage: state.currentPassage.language,
      point: item.point,
      verdict: item.evaluation.verdict,
      percent: item.evaluation.percent,
      dueAt: item.nextReview.dueAt,
      intervalDays: item.nextReview.intervalDays,
      reps: item.nextReview.reps,
      ease: item.nextReview.ease
    };
    if (existingIdx >= 0) deck[existingIdx] = entry;
    else deck.unshift(entry);
  }
  saveJson(STORAGE_KEY_DECK, deck.slice(0, 120));
  updateShelfStats();
}

function formatDue(iso) {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Due now";
  const hours = Math.round(diffMs / 3600000);
  if (hours < 24) return `In ${hours}h`;
  return `In ${Math.round(hours / 24)}d`;
}

function renderDeckView() {
  const history = loadJson(STORAGE_KEY_HISTORY, []);
  const deck = loadJson(STORAGE_KEY_DECK, []);
  const isSample = localStorage.getItem(STORAGE_KEY_SAMPLE) === "1";
  const now = Date.now();

  $("statStreak").textContent = String(computeStreakDays(history));
  $("statSessions").textContent = String(history.length);
  const avg = history.length ? Math.round(history.reduce((s, h) => s + (h.percent || 0), 0) / history.length) : 0;
  $("statAvgScore").textContent = `${avg}%`;
  const dueCount = deck.filter((c) => new Date(c.dueAt).getTime() <= now).length;
  $("statDueCards").textContent = String(dueCount);
  $("deckSampleNotice").hidden = !isSample;
  renderWeekDots(history);

  const deckList = $("deckList");
  deckList.innerHTML = "";
  if (deck.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint-text";
    empty.textContent = "No scheduled cards yet. Score a recall session or load the 3-day sample shelf.";
    deckList.append(empty);
  } else {
    const sorted = [...deck].sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
    for (const card of sorted.slice(0, 18)) {
      const el = document.createElement("div");
      el.className = "index-card";
      const isDue = new Date(card.dueAt).getTime() <= now;
      const head = document.createElement("div");
      head.className = "index-card-head";
      const title = document.createElement("strong");
      title.textContent = card.passageTitle;
      const due = document.createElement("span");
      due.className = `due-tag${isDue ? "" : " ok"}`;
      due.textContent = formatDue(card.dueAt);
      head.append(title, due);
      const p = document.createElement("p");
      p.textContent = card.point;
      const recheck = document.createElement("button");
      recheck.type = "button";
      recheck.className = "btn-ghost-link recheck-btn";
      recheck.textContent = isDue ? "Recheck this page" : "Open this page";
      recheck.addEventListener("click", () => reopenShelfPassage(card));
      el.append(head, p, recheck);
      deckList.append(el);
    }
  }

  const histList = $("historyList");
  histList.innerHTML = "";
  if (history.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint-text";
    empty.textContent = "No completed sessions yet.";
    histList.append(empty);
  } else {
    for (const h of history.slice(0, 10)) {
      const el = document.createElement("div");
      el.className = "index-card";
      const head = document.createElement("div");
      head.className = "index-card-head";
      const t = document.createElement("strong");
      t.textContent = h.title;
      const sc = document.createElement("span");
      sc.className = "due-tag ok";
      sc.textContent = `${h.percent}%`;
      head.append(t, sc);
      const meta = document.createElement("span");
      meta.className = "hint-text";
      meta.textContent = `${h.recalled} recalled, ${h.partial} partial, ${h.missed} missed`;
      el.append(head, meta);
      histList.append(el);
    }
  }
}

function confusionTable(title, matrix) {
  if (!matrix) return "";
  const labels = ["missed", "partial", "recalled"];
  const head = labels.map((label) => `<th>${label}</th>`).join("");
  const body = labels.map((gold) => {
    const cells = labels.map((pred) => {
      const n = Number(matrix?.[gold]?.[pred] ?? 0);
      const cls = gold === pred ? "cm-hit" : (n ? "cm-miss" : "");
      return `<td class="${cls}">${n}</td>`;
    }).join("");
    return `<tr><th>${gold}</th>${cells}</tr>`;
  }).join("");
  return `<div class="cm-card"><h4>${title}</h4><table class="eval-table cm-table"><thead><tr><th>gold \\ pred</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function languageBreakdownTable(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const body = rows.map((row) => `<tr><td>${row.label || row.lang}</td><td>${row.n}</td><td>${row.prismCorrect}/${row.n}</td><td>${row.chat105bCorrect}/${row.n}</td><td>${row.hybridCorrect}/${row.n}</td></tr>`).join("");
  return `<div class="eval-scroll"><table class="eval-table lang-eval-table"><thead><tr><th>Language</th><th>Items</th><th>Prism</th><th>105B</th><th>Hybrid</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------- Eval Drawer ----------
async function loadEvalSummary() {
  const wrap = $("evalSummaryWrap");
  if (!wrap) return;
  try {
    const res = await fetch("/api/eval");
    const data = await res.json();
    const s = data.eval || data.summary;
    if (!res.ok || !data.ok || !s) throw new Error("Eval pending");
    const p = s.prism;
    const c = s.chat105b;
    const h = s.hybrid;
    const pct = (x) => `${(Number(x) * 100).toFixed(1)}%`;
    const rows = [
      { name: "System-1: sarvam-prism", m: p, cls: "saffron" },
      { name: "System-2: sarvam-105b JSON", m: c, cls: "" },
      ...(h ? [{ name: "Hybrid: Prism, escalate topProb < 0.65 to 105B", m: h, cls: "hybrid" }] : [])
    ];
    const body = rows.map(({ name, m, cls }) => `
      <tr class="${cls === "hybrid" ? "eval-hybrid-row" : ""}">
        <td>${name}</td>
        <td><strong>${pct(m.accuracy)}</strong> (${Math.round(m.accuracy * m.n)}/${m.n})<div class="eval-bar-track"><div class="eval-bar-fill ${cls}" style="width:${m.accuracy * 100}%"></div></div></td>
        <td>${Number(m.kappa).toFixed(4)}</td>
        <td>${m.medianMs} ms</td>
        <td>${m.p90Ms} ms</td>
        <td>${m.escalationRate == null ? "n/a" : `${(m.escalationRate * 100).toFixed(1)}% (${m.escalatedCount}/${m.n})`}</td>
        <td>Rs ${Number(m.estimatedCostInr).toFixed(4)}</td>
      </tr>`).join("");
    const escalated = Array.isArray(s.escalatedItems) ? s.escalatedItems : [];
    const badges = escalated.map((e) => `<span class="escalated-pill" title="Prism said ${e.prism} (topProb ${Number(e.prismTopProb).toFixed(2)}); 105B re-grade: ${e.hybrid}; gold: ${e.gold}">${e.id} · ${e.lang}</span>`).join("");
    wrap.innerHTML = `
      <p class="hint-text" style="margin:0">Balanced <strong>n=${s.n}</strong> recall items across ${s.languages.length} languages: ${s.languages.join(", ")} (ran ${s.ranAt}). Same items for all three graders.</p>
      <div class="eval-scroll">
      <table class="eval-table eval-table-3">
        <thead>
          <tr><th>Grader</th><th>Accuracy</th><th>Kappa</th><th>Median</th><th>p90</th><th>Escalated</th><th>Est. cost</th></tr>
        </thead>
        <tbody>${body}
        </tbody>
      </table>
      </div>
      <p class="hint-text" style="margin:0">Prism mean topProb: ${Number(p.meanTopProb).toFixed(3)}. Uncertain items (topProb &lt; 0.65): ${p.uncertainCount}. The hybrid keeps Prism's speed on confident lines and asks 105B only about the unsure ones.</p>
      ${badges ? `<div class="escalated-list"><span class="stamp-mini">105B RE-GRADED</span>${badges}</div>` : ""}
      <div class="cm-grid">
        ${confusionTable("Prism", p.confusionMatrix)}
        ${confusionTable("105B", c.confusionMatrix)}
        ${confusionTable("Hybrid", h && h.confusionMatrix)}
      </div>
      <p class="hint-text" style="margin:0">Confusion matrices use gold labels as rows and model labels as columns. Prism is correct on every recalled and missed item. Its misses sit on the partial boundary.</p>
      ${languageBreakdownTable(s.languageBreakdown)}
      <p class="hint-text" style="margin:0">Language rows count labelled eval items, not live reader sessions. Hinglish is the only group where Prism missed more than one item.</p>
    `;
  } catch {
    wrap.textContent = "Run npm run eval:prism to populate the 30-item benchmark summary.";
  }
}


// ---------- 10-script comfort language ribbon ----------
function renderScriptRibbon() {
  const track = $("scriptRibbonTrack");
  if (!track) return;
  track.innerHTML = "";
  RIBBON_CODES.forEach((code, idx) => {
    const info = getLangInfo(code);
    if (idx > 0) {
      const dot = document.createElement("span");
      dot.className = "script-dot";
      dot.setAttribute("aria-hidden", "true");
      dot.textContent = "·";
      track.append(dot);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "script-chip";
    btn.dataset.lang = code;
    btn.lang = code.split("-")[0];
    btn.textContent = info.nativeName;
    btn.title = `${info.name}: use this voice and feedback language`;
    btn.setAttribute("aria-pressed", state.sessionLang === code ? "true" : "false");
    btn.classList.toggle("active", state.sessionLang === code);
    btn.addEventListener("click", () => chooseComfortLanguage(code));
    track.append(btn);
  });
  const voice = $("scriptRibbonVoice");
  if (voice) voice.textContent = getLangInfo(state.sessionLang).speaker || "";
}

function chooseComfortLanguage(code) {
  state.sessionLang = code;
  if ($("globalLangSelect")) $("globalLangSelect").value = code;
  updateSpeakerBadge(code);
  renderScriptRibbon();
  if (state.act === "read" && state.analysisBase) translateAnalysisTo(code);
  if (state.act === "mirror" && state.cardResultBase) {
    if ($("cardLangSelect")) $("cardLangSelect").value = code;
    switchCardLang(code);
  }
}

let previewStopTimer = null;
async function playScriptPreview() {
  const audio = $("scriptPreviewAudio");
  const btn = $("scriptPreviewBtn");
  if (!audio) return;
  const lang = RIBBON_CODES.includes(state.sessionLang) || state.sessionLang === "en-IN" ? state.sessionLang : "en-IN";
  const text = SCRIPT_PREVIEW_LINES[lang] || SCRIPT_PREVIEW_LINES["en-IN"];
  clearTimeout(previewStopTimer);
  if (!audio.paused) {
    audio.pause();
    btn?.classList.remove("playing");
    return;
  }
  btn?.classList.add("loading");
  try {
    const data = await apiPost("/api/tts", { text, language: lang });
    audio.src = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
    await audio.play();
    btn?.classList.remove("loading");
    btn?.classList.add("playing");
    previewStopTimer = setTimeout(() => {
      audio.pause();
      btn?.classList.remove("playing");
    }, 3000);
    audio.onended = () => {
      clearTimeout(previewStopTimer);
      btn?.classList.remove("playing");
    };
    recordMetric("Voice preview", data.model || "bulbul:v4-flash", data.latencyMs || 0, `${lang}${data.cached ? " cache hit" : ""}`);
  } catch (err) {
    btn?.classList.remove("loading");
    showToast(err.message, true);
  }
}

// ---------- Book Spine Rail & Passage Loading ----------
function renderSpineRail() {
  const rail = $("spineRail");
  if (!rail) return;
  rail.innerHTML = "";
  const list = state.filterLang === "all"
    ? state.passages
    : state.passages.filter((p) => p.language === state.filterLang);

  list.forEach((p, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "option";
    const colorClass = SPINE_COLORS[state.passages.indexOf(p) % SPINE_COLORS.length] || SPINE_COLORS[idx % SPINE_COLORS.length];
    const isActive = state.currentPassage?.id === p.id;
    btn.className = `book-spine ${colorClass}${isActive ? " active" : ""}`;
    btn.setAttribute("aria-selected", isActive ? "true" : "false");

    const lang = document.createElement("span");
    lang.className = "spine-lang";
    lang.textContent = spineLangLabel(p.language);

    const title = document.createElement("span");
    title.className = "spine-title";
    title.textContent = p.title;

    const author = document.createElement("span");
    author.className = "spine-author";
    author.textContent = p.author;

    btn.append(lang, title, author);
    btn.addEventListener("click", () => openLibraryPassage(p.id));
    rail.append(btn);
  });
}

async function openLibraryPassage(id) {
  try {
    const res = await fetch(`/api/passages/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "Could not load passage");
    loadPassageOntoDesk(data.passage);
  } catch (err) {
    showToast(err.message, true);
  }
}

function loadPassageOntoDesk(passage) {
  const surface = $("pageSurface");
  const isSwap = Boolean(state.currentPassage && state.currentPassage.id !== passage.id);

  const apply = () => {
    state.currentPassage = passage;
    state.analysis = null;
    state.analysisBase = null;
    state.cardResult = null;
    state.cardResultBase = null;
    state.cardIsSample = false;
    state.sessionLang = passage.language || "en-IN";
    state.cardLang = state.sessionLang;
    state.lastTtsKey = null;

    if ($("globalLangSelect") && state.languages.some((l) => l.code === state.sessionLang)) {
      $("globalLangSelect").value = state.sessionLang;
    }
    if ($("cardLangSelect") && state.languages.some((l) => l.code === state.cardLang)) {
      $("cardLangSelect").value = state.cardLang;
    }
    updateSpeakerBadge(state.cardLang);
    renderScriptRibbon();

    const idx = state.passages.findIndex((p) => p.id === passage.id);
    const folioNum = idx >= 0 ? String(idx + 1).padStart(2, "0") : "EX";
    $("folioStamp").textContent = `FOLIO ${folioNum}`;
    $("readCategoryTag").textContent = passage.category || "Selected Page";
    $("readLangTag").textContent = getLangInfo(passage.language).nativeName;
    $("readTimeMeta").textContent = `~${passage.readMinutes || 1} min read`;
    $("ribbonText").textContent = getShortLang(passage.language);
    $("readTitle").textContent = passage.title;
    $("readAuthor").textContent = `${passage.author || "Public-domain edition"}${passage.year ? ` (${passage.year})` : ""}`;

    const textEl = $("readText");
    textEl.textContent = passage.text;
    const isIndic = INDIC_SCRIPT_RE.test(passage.text);
    textEl.classList.toggle("indic-script", isIndic);
    textEl.classList.toggle("drop-cap", !isIndic);

    $("readSource").textContent = passage.source || "Reader-supplied text. Processed privately in memory.";
    $("recallTranscript").value = "";
    $("sttMeta").textContent = "";
    $("readAudioWrap").hidden = true;
    $("prepareBtn").textContent = "Listen & prep gist";
    $("recallPromptBanner").textContent = "The page is veiled. Explain the key ideas back in your own voice, in English, Hindi, Hinglish, or any of 10 Indian languages.";

    stopCardAudio();
    renderSpineRail();
    setAct("read");
  };

  if (isSwap && surface && !prefersReducedMotion()) {
    surface.classList.add("switching");
    setTimeout(() => {
      apply();
      surface.classList.remove("switching");
    }, 180);
  } else {
    apply();
  }
}

// ---------- Act I: Prepare Gist & Listen ----------
async function handlePrepare() {
  if (!state.currentPassage) return;
  const btn = $("prepareBtn");
  btn.disabled = true;
  btn.textContent = "Preparing gist...";
  try {
    const data = await apiPost("/api/analyze", {
      text: state.currentPassage.text,
      title: state.currentPassage.title,
      language: state.currentPassage.language
    });
    state.analysisBase = data;
    state.analysis = data;
    state.sessionLang = $("globalLangSelect").value || state.currentPassage.language;
    renderAnalysis();
    recordMetric("Prepare gist", data.model || "sarvam-105b", data.latencyMs || 0, data.cached ? "cache hit" : `${data.keyPoints.length} key points`);
    if (state.sessionLang !== state.currentPassage.language) {
      await translateAnalysisTo(state.sessionLang);
    }
    showToast(data.cached ? "Loaded gist from local cache." : "Gist ready. Close page when you want to speak.");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = state.analysisBase ? "Refresh gist" : "Listen & prep gist";
  }
}

function renderAnalysis() {
  const a = state.analysis;
  if (!a) return;
  $("summaryText").textContent = a.summary;
  $("promptText").textContent = a.recallPrompt;
  $("keyPointCountBadge").textContent = `${a.keyPoints.length} key points veiled until recall`;
  $("analyzeLatencyBadge").textContent = a.cached
    ? "Local cache"
    : `${a.model || "sarvam-105b"}: ${a.latencyMs || 0} ms`;

  const ktList = $("keytermsList");
  ktList.innerHTML = "";
  const terms = a.keyterms || [];
  if (terms.length > 0) {
    $("keytermsRow").hidden = false;
    for (const t of terms.slice(0, 10)) {
      const span = document.createElement("span");
      span.className = "kt-chip";
      span.textContent = t;
      ktList.append(span);
    }
  } else {
    $("keytermsRow").hidden = true;
  }
  $("analysisReady").hidden = false;
  $("recallPromptBanner").textContent = a.recallPrompt || $("recallPromptBanner").textContent;
}

async function translateAnalysisTo(targetLang) {
  if (!state.analysisBase) return;
  if (targetLang === state.currentPassage.language) {
    state.sessionLang = targetLang;
    state.analysis = state.analysisBase;
    renderAnalysis();
    return;
  }
  try {
    const data = await apiPost("/api/translate", {
      sourceLanguage: state.currentPassage.language,
      targetLanguage: targetLang,
      items: [state.analysisBase.summary, state.analysisBase.recallPrompt]
    });
    state.sessionLang = targetLang;
    state.analysis = {
      ...state.analysisBase,
      summary: data.translated[0] || state.analysisBase.summary,
      recallPrompt: data.translated[1] || state.analysisBase.recallPrompt
    };
    renderAnalysis();
    recordMetric("Translate gist", data.model || "mayura:v1", data.latencyMs || 0, targetLang);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function playInlineTts(text, language, triggerBtn) {
  if (!text) return;
  const orig = triggerBtn.textContent;
  triggerBtn.disabled = true;
  triggerBtn.textContent = "Synthesizing...";
  try {
    const data = await apiPost("/api/tts", { text, language });
    const player = $("readAudioPlayer");
    player.src = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
    $("readAudioWrap").hidden = false;
    $("readAudioMeta").textContent = `${data.model} (${data.speaker})${data.cached ? " - cached" : ` - ${data.latencyMs} ms`}`;
    recordMetric("TTS", data.model || "bulbul:v4-flash", data.latencyMs || 0, data.cached ? "cache hit" : data.speaker);
    await player.play().catch(() => {});
  } catch (err) {
    showToast(err.message, true);
  } finally {
    triggerBtn.disabled = false;
    triggerBtn.textContent = orig;
  }
}

// ---------- Act II: 60fps Organic Voice Ink-Orb ----------
class VoiceOrb {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.rafId = null;
    this.running = false;
    this.targetLevel = 0;
    this.level = 0;
    this.phase = 0;
    this.ripples = [];
    this.lastRippleAt = 0;
  }

  setLevel(lvl) {
    this.targetLevel = Math.max(0, Math.min(1, lvl));
  }

  pulse(strength = 0.42) {
    this.targetLevel = Math.max(this.targetLevel, strength);
    this.ripples.push({ r: 42, alpha: 0.48, speed: 1.55 });
  }

  start() {
    if (!this.canvas || !this.ctx || this.running) return;
    this.running = true;
    this.resize();
    if (prefersReducedMotion()) {
      this.drawFrame(0);
      return;
    }
    const tick = (now) => {
      if (!this.running) return;
      this.drawFrame(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 196;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  drawOrganicBlob(cx, cy, baseR, amp, freqA, freqB, phaseShift, fill) {
    const ctx = this.ctx;
    const pts = 72;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wave =
        Math.sin(a * freqA + this.phase + phaseShift) * amp +
        Math.cos(a * freqB - this.phase * 1.25 + phaseShift) * (amp * 0.6);
      const r = baseR + wave;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  drawFrame(now) {
    const ctx = this.ctx;
    const size = 196;
    const cx = size / 2;
    const cy = size / 2;
    const isRecording = Boolean(state.recorder?.recording);
    const isDark = document.body.classList.contains("dark");

    const decayTarget = isRecording ? this.targetLevel : state.typingPulse;
    this.level += (decayTarget - this.level) * 0.14;
    state.typingPulse *= 0.92;
    this.phase += 0.022 + this.level * 0.045;

    ctx.clearRect(0, 0, size, size);

    if ((isRecording && this.level > 0.12) && now - this.lastRippleAt > 420) {
      this.ripples.push({ r: 42 + this.level * 12, alpha: 0.36 + this.level * 0.25, speed: 0.85 + this.level * 0.9 });
      this.lastRippleAt = now;
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += rp.speed;
      rp.alpha *= 0.972;
      if (rp.alpha < 0.02 || rp.r > 96) {
        this.ripples.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = isRecording
        ? `rgba(233, 108, 47, ${rp.alpha.toFixed(3)})`
        : `rgba(49, 51, 163, ${(rp.alpha * 0.7).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    const breathe = Math.sin(this.phase * 0.9) * 2.5;
    const baseR = 46 + this.level * 22 + breathe;

    this.drawOrganicBlob(
      cx, cy,
      baseR + 10,
      3.5 + this.level * 9,
      3, 5, 0,
      isDark ? "rgba(140, 146, 255, 0.20)" : "rgba(49, 51, 163, 0.15)"
    );
    this.drawOrganicBlob(
      cx, cy,
      baseR + 4,
      3 + this.level * 7,
      4, 3, 1.9,
      isRecording ? "rgba(255, 176, 83, 0.34)" : "rgba(255, 176, 83, 0.22)"
    );
    this.drawOrganicBlob(
      cx, cy,
      baseR - 1,
      2.5 + this.level * 6,
      5, 2, 3.8,
      isRecording ? "rgba(233, 108, 47, 0.36)" : (isDark ? "rgba(233, 108, 47, 0.22)" : "rgba(49, 51, 163, 0.18)")
    );
  }
}

const voiceOrb = new VoiceOrb($("voiceOrbCanvas"));

async function toggleRecording() {
  const btn = $("recordBtn");
  const label = $("recordBtnLabel");

  if (!state.recorder || !state.recorder.recording) {
    state.recorder = new WavRecorder({
      maxSeconds: 30,
      onLevel: (lvl) => voiceOrb.setLevel(lvl),
      onMaxReached: () => {
        if (state.recorder?.recording) toggleRecording();
      }
    });
    try {
      await state.recorder.start();
      btn.classList.add("recording");
      btn.setAttribute("aria-label", "Stop recording");
      label.textContent = "Listening... tap orb to stop";
      state.recordStartedAt = Date.now();
      clearInterval(state.recordInterval);
      state.recordInterval = setInterval(() => {
        const secs = Math.floor((Date.now() - state.recordStartedAt) / 1000);
        $("recordTimer").textContent = `00:${String(secs).padStart(2, "0")}`;
      }, 250);
    } catch {
      showToast("Microphone unavailable. Type your recall below or insert the Hinglish sample.", true, 4500);
    }
    return;
  }

  clearInterval(state.recordInterval);
  btn.classList.remove("recording");
  btn.setAttribute("aria-label", "Start speaking your recall");
  label.textContent = "Transcribing with Saaras v4...";
  voiceOrb.setLevel(0);

  const wavBlob = await state.recorder.stop();
  if (!wavBlob) {
    label.textContent = "Tap orb to speak";
    return;
  }

  try {
    const audioBase64 = await blobToBase64(wavBlob);
    const data = await apiPost("/api/transcribe", {
      audioBase64,
      language: $("globalLangSelect").value || "en-IN",
      keyterms: state.analysisBase?.keyterms || []
    });
    $("recallTranscript").value = data.transcript || "";
    $("sttMeta").textContent = `saaras:v4 (${data.languageCode || "auto"}) - ${data.latencyMs} ms, ${data.keytermsCount || 0} keyterms`;
    recordMetric("Transcribe", data.model || "saaras:v4", data.latencyMs || 0, data.languageCode || "codemix");
    showToast("Transcript ready. Check your recall with Sarvam Prism.");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    label.textContent = "Tap orb to speak";
  }
}

// ---------- Act III: Prism Recall Scoring & Instant Honest Preview ----------
async function handleScore() {
  const transcript = $("recallTranscript").value.trim();
  if (transcript.length < 8) {
    showToast("Speak or type at least a short sentence about what you remember.", true);
    return;
  }
  const btn = $("scoreBtn");
  btn.disabled = true;
  const origHtml = btn.innerHTML;
  btn.textContent = "Scoring with Sarvam Prism...";

  try {
    if (!state.analysisBase) {
      const a = await apiPost("/api/analyze", {
        text: state.currentPassage.text,
        title: state.currentPassage.title,
        language: state.currentPassage.language
      });
      state.analysisBase = a;
      state.analysis = a;
      recordMetric("Prepare gist", a.model || "sarvam-105b", a.latencyMs || 0, a.cached ? "cache hit" : `${a.keyPoints.length} key points`);
    }

    const deck = loadJson(STORAGE_KEY_DECK, []);
    const keyPointsWithPrev = state.analysisBase.keyPoints.map((kp) => {
      const prev = deck.find((c) => c.cardId === `${state.currentPassage.id}:${kp.id}`);
      return prev
        ? { ...kp, prevSchedule: { reps: prev.reps, intervalDays: prev.intervalDays, ease: prev.ease } }
        : kp;
    });

    const data = await apiPost("/api/recall/score", {
      text: state.currentPassage.text,
      transcript,
      keyPoints: keyPointsWithPrev,
      language: state.currentPassage.language,
      includeFollowUp: true
    });

    state.cardIsSample = false;
    state.cardResultBase = { ...data, transcript };
    state.cardResult = { ...data, transcript };
    state.cardLang = state.currentPassage.language;
    state.lastTtsKey = null;
    if ($("cardLangSelect")) $("cardLangSelect").value = state.cardLang;
    updateSpeakerBadge(state.cardLang);

    saveSessionToLocal(data);
    renderRecallCard();
    recordMetric("Recall score", data.model || "sarvam-prism", data.latencyMs || 0, `${data.summary.overallPercent}% expected`);
    if (data.followUp?.latencyMs) {
      recordMetric("Socratic marginalia", data.followUp.model || "sarvam-105b-conversations", data.followUp.latencyMs, "targeted gap");
    }
    setAct("mirror");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  }
}

function buildSampleMirror(passage) {
  const isHi = passage.language?.startsWith("hi");
  const rawSents = (passage.text || "")
    .split(/(?<=[.!?।;:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (passage.id === "en-gitanjali-35" && rawSents.length >= 4) {
    return {
      isSample: true,
      model: "sarvam-prism",
      latencyMs: 348,
      escalatedCount: 1,
      usage: { input_tokens: 184, output_tokens: 0 },
      transcript: "I remember Tagore writes about a fearless mind, free knowledge, and not dividing the world with narrow walls. Something about truth too, but I forgot the desert sand metaphor.",
      summary: { overallPercent: 64, grade: "solid", recalledCount: 2, partialCount: 1, missedCount: 1, total: 4 },
      sentenceMap: rawSents.map((text, idx) => {
        if (idx <= 1) return { text, verdict: "recalled", keyPointIds: ["kp_1"] };
        if (idx === 2) return { text, verdict: "recalled", keyPointIds: ["kp_2"] };
        if (idx === 3 || idx === 4) return { text, verdict: "partial", keyPointIds: ["kp_3"] };
        return { text, verdict: "missed", keyPointIds: ["kp_4"] };
      }),
      followUp: {
        encouragement: "You nailed the opening vision of fearless inquiry and a borderless world.",
        followUpQuestion: "What vivid image does Tagore use for dead habit swallowing reason?",
        rereadTip: "Tap the red line on the page, or press play above to hear only what you missed."
      },
      items: [
        {
          id: "kp_1",
          point: "A country where the mind is fearless and knowledge is free.",
          evidence: "Where the mind is without fear and the head is held high; where knowledge is free;",
          evaluation: { verdict: "recalled", score: 1.88, percent: 94, topProb: 0.91, uncertain: false, probabilities: { missed: 0.02, partial: 0.07, recalled: 0.91 } },
          nextReview: { dueAt: new Date(Date.now() + 7 * 86400000).toISOString() }
        },
        {
          id: "kp_2",
          point: "The world must not be divided by narrow domestic walls.",
          evidence: "where the world has not been broken up into fragments by narrow domestic walls;",
          evaluation: { verdict: "recalled", score: 1.76, percent: 88, topProb: 0.84, uncertain: false, probabilities: { missed: 0.03, partial: 0.13, recalled: 0.84 } },
          nextReview: { dueAt: new Date(Date.now() + 3 * 86400000).toISOString() }
        },
        {
          id: "kp_3",
          point: "Words grounded in truth paired with tireless striving toward perfection.",
          evidence: "where words come out from the depth of truth; where tireless striving stretches its arms towards perfection;",
          gradedBy: "105b-escalated", evaluation: { verdict: "partial", prismVerdict: "partial", score: 0.96, percent: 48, topProb: 0.58, uncertain: true, probabilities: { missed: 0.23, partial: 0.58, recalled: 0.19 } },
          nextReview: { dueAt: new Date(Date.now() + 86400000).toISOString() }
        },
        {
          id: "kp_4",
          point: "Reason must not lose itself in the dreary desert sand of dead habit.",
          evidence: "where the clear stream of reason has not lost its way into the dreary desert sand of dead habit;",
          evaluation: { verdict: "missed", score: 0.14, percent: 7, topProb: 0.89, uncertain: false, probabilities: { missed: 0.89, partial: 0.08, recalled: 0.03 } },
          nextReview: { dueAt: new Date(Date.now() + 3600000).toISOString() }
        }
      ]
    };
  }

  const pick = (i) => rawSents[Math.min(i, Math.max(0, rawSents.length - 1))] || passage.text.slice(0, 90);
  const sMap = rawSents.map((text, idx) => {
    const mod = idx % 3;
    if (mod === 0) return { text, verdict: "recalled", keyPointIds: ["kp_1"] };
    if (mod === 1) return { text, verdict: "partial", keyPointIds: ["kp_2"] };
    return { text, verdict: "missed", keyPointIds: ["kp_3"] };
  });

  return {
    isSample: true,
    model: "sarvam-prism",
    latencyMs: 351,
    escalatedCount: 1,
    usage: { input_tokens: 172, output_tokens: 0 },
    transcript: isHi
      ? "Mujhe pehla hissa yaad hai, lekin beech ka detail aur aakhri conclusion thoda fuzzy reh gaya."
      : "I remember the opening idea clearly, though the middle detail and final image slipped my mind.",
    summary: { overallPercent: 56, grade: "solid", recalledCount: 1, partialCount: 1, missedCount: 1, total: 3 },
    sentenceMap: sMap,
    followUp: {
      encouragement: isHi ? "शुरुआती मुख्य विचार आपने बिल्कुल सही पकड़ा।" : "Good anchor on the opening idea.",
      followUpQuestion: isHi
        ? "लेख के अंत में कौन सा मुख्य संदेश छूट गया?"
        : "Which detail in the closing line shifts the meaning of the page?",
      rereadTip: "This is a clearly labeled sample preview. Run Blind Recall for a live Prism score."
    },
    items: [
      {
        id: "kp_1",
        point: isHi ? "पाठ का शुरुआती मुख्य संदर्भ और विचार।" : "Opening framing and central claim of the page.",
        evidence: pick(0),
        evaluation: { verdict: "recalled", score: 1.82, percent: 91, topProb: 0.88, uncertain: false, probabilities: { missed: 0.03, partial: 0.09, recalled: 0.88 } },
        nextReview: { dueAt: new Date(Date.now() + 7 * 86400000).toISOString() }
      },
      {
        id: "kp_2",
        point: isHi ? "बीच का सहायक तर्क या उदाहरण।" : "Supporting contrast or turning detail mid-passage.",
        evidence: pick(1),
        gradedBy: "105b-escalated",
        evaluation: { verdict: "partial", prismVerdict: "partial", score: 0.98, percent: 49, topProb: 0.59, uncertain: true, probabilities: { missed: 0.21, partial: 0.59, recalled: 0.20 } },
        nextReview: { dueAt: new Date(Date.now() + 86400000).toISOString() }
      },
      {
        id: "kp_3",
        point: isHi ? "अंतिम निष्कर्ष और मुख्य छवि।" : "Closing takeaway and concluding image.",
        evidence: pick(rawSents.length - 1),
        evaluation: { verdict: "missed", score: 0.16, percent: 8, topProb: 0.87, uncertain: false, probabilities: { missed: 0.87, partial: 0.09, recalled: 0.04 } },
        nextReview: { dueAt: new Date(Date.now() + 3600000).toISOString() }
      }
    ]
  };
}

function openSamplePreview() {
  if (!state.currentPassage) return;
  const sample = buildSampleMirror(state.currentPassage);
  state.cardIsSample = true;
  state.cardResultBase = sample;
  state.cardResult = sample;
  state.cardLang = state.currentPassage.language || "en-IN";
  state.lastTtsKey = null;
  if ($("cardLangSelect")) $("cardLangSelect").value = state.cardLang;
  updateSpeakerBadge(state.cardLang);
  renderRecallCard();
  setAct("mirror");
}

function renderRecallMirror(sentenceMap = []) {
  const body = $("recallMirrorBody");
  body.innerHTML = "";
  const isIndic = INDIC_SCRIPT_RE.test(state.currentPassage?.text || "");
  body.classList.toggle("indic-script", isIndic);

  if (!Array.isArray(sentenceMap) || sentenceMap.length === 0) {
    body.textContent = state.currentPassage?.text || "";
    return;
  }

  let sweepIdx = 0;
  for (const s of sentenceMap) {
    const span = document.createElement("span");
    span.className = `mirror-sent ${s.verdict}`;
    span.textContent = s.text + " ";
    if (s.verdict !== "neutral") {
      span.style.setProperty("--hl-delay", `${sweepIdx * 170}ms`);
      sweepIdx++;
      span.title = `${s.verdict.toUpperCase()} - click to view Prism probabilities`;
    }
    if (s.keyPointIds?.length > 0) {
      span.addEventListener("click", () => {
        const target = document.getElementById(`kp-card-${s.keyPointIds[0]}`);
        if (target) {
          target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
          target.classList.add("pulse-focus");
          setTimeout(() => target.classList.remove("pulse-focus"), 1500);
        }
      });
    }
    body.append(span);
  }
}

function renderRecallCard() {
  const r = state.cardResult;
  if (!r) return;
  const s = r.summary;

  const gradeLabels = {
    strong: "Strong recall",
    solid: "Solid recall, mind the amber & red lines",
    "needs-reread": "Worth a quick reread"
  };
  $("cardGradeTag").textContent = gradeLabels[s.grade] || "Recall Mirror";
  $("cardSampleNote").hidden = !state.cardIsSample;
  $("mirrorSampleBadge").hidden = !state.cardIsSample;

  $("scorePercent").textContent = `${s.overallPercent}%`;
  const ring = $("scoreRingFill");
  const circumference = 232.48;
  ring.classList.remove("strong", "solid", "needs-reread");
  ring.classList.add(s.grade || "solid");
  ring.style.strokeDashoffset = String(circumference);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const targetOffset = circumference * (1 - Math.max(0, Math.min(100, s.overallPercent)) / 100);
      ring.style.strokeDashoffset = String(targetOffset.toFixed(2));
    });
  });

  $("countRecalled").textContent = String(s.recalledCount);
  $("countPartial").textContent = String(s.partialCount);
  $("countMissed").textContent = String(s.missedCount);
  const escalated = Number(r.escalatedCount || 0);
  $("cardLatencyMeta").textContent = state.cardIsSample
    ? `Sample preview shape | hybrid router: Prism first, ${escalated} unsure line re-checked by 105B`
    : `hybrid router | sarvam-prism: ${r.prismLatencyMs ?? r.latencyMs ?? 0} ms${escalated ? ` + 105B re-grade: ${r.escalationLatencyMs || 0} ms` : ""} | ${escalated} of ${r.items.length} lines escalated (topProb < 0.65)`;

  stopCardAudio();
  renderRecallMirror(r.sentenceMap);

  if (r.followUp && (r.followUp.followUpQuestion || r.followUp.encouragement)) {
    $("followUpPanel").hidden = false;
    $("followUpEncouragement").textContent = r.followUp.encouragement || "";
    $("followUpQuestion").textContent = r.followUp.followUpQuestion || "";
    $("followUpTip").textContent = r.followUp.rereadTip || "";
  } else {
    $("followUpPanel").hidden = true;
  }

  const list = $("keypointsResultList");
  list.innerHTML = "";
  const pendingBars = [];

  for (const item of r.items) {
    const ev = item.evaluation;
    const pM = Math.round((ev.probabilities.missed || 0) * 100);
    const pP = Math.round((ev.probabilities.partial || 0) * 100);
    const pR = Math.round((ev.probabilities.recalled || 0) * 100);
    const topProb = Number(ev.topProb ?? ev.confidence ?? Math.max(ev.probabilities.missed, ev.probabilities.partial, ev.probabilities.recalled));
    const uncertain = Boolean(ev.uncertain || topProb < 0.65);

    const card = document.createElement("div");
    card.id = `kp-card-${item.id}`;
    card.className = `kp-card ${ev.verdict}`;

    const head = document.createElement("div");
    head.className = "kp-head";
    const pills = document.createElement("div");
    pills.className = "kp-pills";
    const pill = document.createElement("span");
    pill.className = `verdict-pill ${ev.verdict}`;
    pill.textContent = `${ev.verdict} (${ev.percent}%)`;
    pills.append(pill);
    if (item.gradedBy === "105b-escalated") {
      const ePill = document.createElement("span");
      ePill.className = "escalated-pill";
      const before = ev.prismVerdict && ev.prismVerdict !== ev.verdict ? ` (${ev.prismVerdict} to ${ev.verdict})` : "";
      ePill.textContent = `105B re-grade${before}`;
      ePill.title = `Prism topProb ${topProb.toFixed(2)} was below 0.65, so sarvam-105b-conversations re-graded this line.`;
      pills.append(ePill);
    } else if (uncertain) {
      const uPill = document.createElement("span");
      uPill.className = "uncertain-pill";
      uPill.textContent = "Uncertain, check this line";
      pills.append(uPill);
    }
    const sched = document.createElement("span");
    sched.className = "kp-sched";
    sched.textContent = item.nextReview ? `Next: ${formatDue(item.nextReview.dueAt)}` : "";
    head.append(pills, sched);

    const point = document.createElement("p");
    point.className = "kp-point";
    point.textContent = item.point;

    const evidence = document.createElement("blockquote");
    evidence.className = "kp-evidence";
    evidence.textContent = item.evidence ? `"${item.evidence}"` : "";

    const bar = document.createElement("div");
    bar.className = "prob-bar";
    const sM = document.createElement("div");
    sM.className = "prob-seg missed";
    sM.style.width = prefersReducedMotion() ? `${pM}%` : "0%";
    const sP = document.createElement("div");
    sP.className = "prob-seg partial";
    sP.style.width = prefersReducedMotion() ? `${pP}%` : "0%";
    const sR = document.createElement("div");
    sR.className = "prob-seg recalled";
    sR.style.width = prefersReducedMotion() ? `${pR}%` : "0%";
    bar.append(sM, sP, sR);
    pendingBars.push([sM, pM], [sP, pP], [sR, pR]);

    const legend = document.createElement("div");
    legend.className = "prob-legend";
    legend.innerHTML = `<span>Missed ${pM}%</span><span>Partial ${pP}%</span><span>Recalled ${pR}%</span><span>Expected ${Number(ev.score).toFixed(2)}/2</span><span>topProb ${topProb.toFixed(2)}</span>`;

    card.append(head, point);
    if (item.evidence) card.append(evidence);
    card.append(bar, legend);
    list.append(card);
  }

  if (!prefersReducedMotion()) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        for (const [el, pct] of pendingBars) el.style.width = `${pct}%`;
      });
    });
  }

  $("cardTranscriptText").textContent = r.transcript;
}

async function switchCardLang(targetLang) {
  updateSpeakerBadge(targetLang);
  if (!state.cardResultBase || targetLang === state.cardLang) return;
  state.lastTtsKey = null;

  if (targetLang === state.currentPassage.language) {
    state.cardLang = targetLang;
    state.cardResult = state.cardResultBase;
    renderRecallCard();
    return;
  }

  try {
    showToast(`Translating feedback to ${getLangInfo(targetLang).name} via Mayura v1...`);
    const base = state.cardResultBase;
    const texts = [
      ...base.items.map((i) => i.point),
      base.followUp?.encouragement || "",
      base.followUp?.followUpQuestion || "",
      base.followUp?.rereadTip || ""
    ];
    const data = await apiPost("/api/translate", {
      sourceLanguage: state.currentPassage.language,
      targetLanguage: targetLang,
      items: texts
    });
    const n = base.items.length;
    state.cardLang = targetLang;
    state.cardResult = {
      ...base,
      items: base.items.map((item, idx) => ({ ...item, point: data.translated[idx] || item.point })),
      followUp: base.followUp
        ? {
            ...base.followUp,
            encouragement: data.translated[n] || base.followUp.encouragement,
            followUpQuestion: data.translated[n + 1] || base.followUp.followUpQuestion,
            rereadTip: data.translated[n + 2] || base.followUp.rereadTip
          }
        : null
    };
    renderRecallCard();
    recordMetric("Translate card", data.model || "mayura:v1", data.latencyMs || 0, targetLang);
  } catch (err) {
    if ($("cardLangSelect")) $("cardLangSelect").value = state.cardLang;
    showToast(err.message, true);
  }
}

// ---------- "Hear only what I missed (10s)" Audio Player ----------
function setMissedPulse(active) {
  document.querySelectorAll(".mirror-sent.missed, .mirror-sent.partial").forEach((el) => {
    el.classList.toggle("audio-pulse", active);
  });
}

function stopCardAudio() {
  const player = $("cardAudioPlayer");
  if (player) {
    player.pause();
    player.currentTime = 0;
  }
  const btn = $("playFeedbackBtn");
  if (btn) btn.classList.remove("playing");
  const fill = $("audioProgressFill");
  if (fill) fill.style.width = "0%";
  setMissedPulse(false);
}

async function handleMissedAudioToggle() {
  const r = state.cardResult;
  const player = $("cardAudioPlayer");
  const btn = $("playFeedbackBtn");
  const meta = $("cardAudioMeta");
  if (!r || !player || !btn) return;

  if (!player.paused) {
    player.pause();
    btn.classList.remove("playing");
    setMissedPulse(false);
    return;
  }

  const missed = r.items.filter((i) => i.evaluation.verdict !== "recalled");
  const isHi = state.cardLang.startsWith("hi");
  const concise = missed.slice(0, 2).map((m) => m.point).join(". ").slice(0, 240);
  const text = missed.length === 0
    ? (isHi ? "शाबाश! आपने सभी मुख्य बिंदु सही से याद रखे।" : "Great work! You recalled every key point clearly.")
    : (isHi ? `ये बिंदु दोबारा देखिए: ${concise}` : `Here is what you missed: ${concise}`);

  const ttsKey = `${state.cardLang}|${text}`;
  if (state.lastTtsKey === ttsKey && player.src) {
    btn.classList.add("playing");
    setMissedPulse(true);
    await player.play().catch(() => {});
    return;
  }

  btn.disabled = true;
  meta.textContent = `Synthesizing ${getLangInfo(state.cardLang).speaker} via Bulbul v4 Flash...`;
  try {
    const data = await apiPost("/api/tts", { text, language: state.cardLang });
    player.src = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
    state.lastTtsKey = ttsKey;
    updateSpeakerBadge(state.cardLang);
    $("cardSpeakerBadge").textContent = data.speaker || getLangInfo(state.cardLang).speaker;
    meta.textContent = `${data.model} - ${data.cached ? "served from cache" : `${data.latencyMs} ms`}`;
    recordMetric("Missed-only TTS", data.model || "bulbul:v4-flash", data.latencyMs || 0, data.cached ? "cache hit" : data.speaker);
    btn.classList.add("playing");
    setMissedPulse(true);
    await player.play().catch(() => {});
  } catch (err) {
    meta.textContent = err.message;
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ---------- Document AI Upload (split submit + 5s polling) ----------
async function handleDocFile(file) {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    showToast("File exceeds 8 MB limit.", true);
    return;
  }
  const status = $("docStatus");
  status.textContent = `Submitting "${file.name}" to Sarvam Document AI...`;
  try {
    const fileBase64 = await blobToBase64(file);
    const language = $("docLang").value;
    const submitted = await apiPost("/api/doc/submit", {
      fileBase64,
      filename: file.name,
      mimeType: file.type || "application/pdf",
      language
    });
    const startMs = Date.now();
    let result = null;
    for (let attempt = 1; attempt <= 14; attempt++) {
      status.textContent = `Parsing page (job ${submitted.jobId.slice(0, 8)}..., check ${attempt}/14 every 5s)...`;
      await new Promise((r) => setTimeout(r, 5000));
      const res = await fetch(`/api/doc/status/${encodeURIComponent(submitted.jobId)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Document AI polling failed");
      if (data.done) {
        result = data;
        break;
      }
    }
    if (!result) throw new Error("Document AI job timed out. Try a smaller 1 to 2 page scan.");
    const elapsed = Date.now() - startMs;
    $("docExtractedText").value = result.markdown || "";
    $("docMeta").textContent = `Parsed ${result.pagesProcessed || 1} page(s) via ${result.model} in ${elapsed} ms`;
    $("docPreviewWrap").hidden = false;
    status.textContent = "Extraction complete. Review below and open on desk.";
    recordMetric("Document AI", result.model || "sarvam-vision-v1", elapsed, `${result.pagesProcessed || 1} page(s)`);
  } catch (err) {
    status.textContent = "";
    showToast(err.message, true);
  }
}

// ---------- Bootstrap & Event Wiring ----------
async function loadBootstrap() {
  try {
    const [langRes, passRes] = await Promise.all([
      fetch("/api/languages"),
      fetch("/api/passages")
    ]);
    const langData = await langRes.json();
    const passData = await passRes.json();
    if (langData.ok && Array.isArray(langData.languages)) {
      state.languages = langData.languages;
    }
    if (passData.ok && Array.isArray(passData.passages)) {
      state.passages = passData.passages;
    }
  } catch {
    showToast("Could not reach backend API. Reload to retry.", true);
  }

  populateLanguageSelects();
  renderSpineRail();
  renderScriptRibbon();
  updateShelfStats();
  loadEvalSummary();

  if (state.passages.length > 0) {
    await openLibraryPassage(state.passages[0].id);
  }
}

function applyTheme(dark) {
  document.body.classList.toggle("dark", dark);
  localStorage.setItem(STORAGE_KEY_THEME, dark ? "dark" : "light");
  const label = $("themeLabel");
  if (label) label.textContent = dark ? "Day" : "Lamp";
}

document.addEventListener("DOMContentLoaded", () => {
  applyTheme(localStorage.getItem(STORAGE_KEY_THEME) === "dark");
  loadBootstrap();

  $("navHomeBtn").addEventListener("click", () => setAct("read"));
  $("themeToggleBtn").addEventListener("click", () => applyTheme(!document.body.classList.contains("dark")));
  $("openShelfBtn").addEventListener("click", (e) => openOverlay("shelfDrawer", e.currentTarget));
  $("openStackBtn").addEventListener("click", (e) => openOverlay("stackDrawer", e.currentTarget));
  $("scriptPreviewBtn")?.addEventListener("click", playScriptPreview);
  $("globalLangSelect").addEventListener("change", (e) => {
    const lang = e.target.value;
    state.sessionLang = lang;
    updateSpeakerBadge(lang);
    renderScriptRibbon();
    if (state.act === "read" && state.analysisBase) translateAnalysisTo(lang);
    if (state.act === "mirror" && state.cardResultBase) {
      if ($("cardLangSelect")) $("cardLangSelect").value = lang;
      switchCardLang(lang);
    }
  });

  document.querySelectorAll(".act-step").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.actTarget;
      if (target === "read") setAct("read");
      if (target === "recall") setAct("recall");
      if (target === "mirror") {
        if (state.cardResult) setAct("mirror");
        else openSamplePreview();
      }
    });
  });

  $("closePageBtn").addEventListener("click", () => setAct("recall"));
  $("prepareBtn").addEventListener("click", handlePrepare);
  $("previewMirrorBtn").addEventListener("click", openSamplePreview);
  $("playSummaryBtn").addEventListener("click", (e) => playInlineTts(state.analysis?.summary, state.sessionLang, e.currentTarget));
  $("playPromptBtn").addEventListener("click", (e) => playInlineTts(state.analysis?.recallPrompt, state.sessionLang, e.currentTarget));

  $("backToReadBtn").addEventListener("click", () => {
    if (state.recorder?.recording) toggleRecording();
    setAct("read");
  });
  $("recordBtn").addEventListener("click", toggleRecording);
  $("recallTranscript").addEventListener("input", () => {
    state.typingPulse = Math.min(0.45, state.typingPulse + 0.14);
  });
  $("recallTranscript").addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleScore();
    }
  });
  $("fillSampleBtn").addEventListener("click", () => {
    const isHi = state.currentPassage?.language?.startsWith("hi");
    const first = state.analysisBase?.keyPoints?.[0]?.point || (isHi ? "मुख्य विचार" : "a fearless mind and free knowledge");
    $("recallTranscript").value = isHi
      ? `Mujhe yaad hai ki main baat yeh thi: ${first}. Baaki points abhi thoda fuzzy hain.`
      : `I remember ${first}, and not breaking the world into fragments. Baaki closing metaphor abhi fuzzy hai.`;
    voiceOrb.pulse(0.65);
  });
  $("scoreBtn").addEventListener("click", handleScore);
  $("instantDemoFromRecallBtn").addEventListener("click", openSamplePreview);

  $("cardLangSelect").addEventListener("change", (e) => switchCardLang(e.target.value));
  $("playFeedbackBtn").addEventListener("click", handleMissedAudioToggle);
  $("cardAudioPlayer").addEventListener("timeupdate", () => {
    const p = $("cardAudioPlayer");
    if (p.duration > 0) {
      $("audioProgressFill").style.width = `${Math.min(100, (p.currentTime / p.duration) * 100)}%`;
    }
  });
  $("cardAudioPlayer").addEventListener("ended", () => {
    $("playFeedbackBtn").classList.remove("playing");
    $("audioProgressFill").style.width = "100%";
    setMissedPulse(false);
    setTimeout(() => { $("audioProgressFill").style.width = "0%"; }, 650);
  });
  $("retryRecallBtn").addEventListener("click", () => {
    $("recallTranscript").value = "";
    stopCardAudio();
    setAct("recall");
  });
  $("saveShelfBtn").addEventListener("click", () => {
    if (state.cardIsSample) {
      showToast("Sample preview is not saved to your real shelf. Run Blind Recall to log a session.");
      return;
    }
    updateShelfStats();
    showToast("Saved to your local Shelf & 1d/3d/7d recheck queue.");
  });
  $("newPassageBtn").addEventListener("click", () => {
    stopCardAudio();
    setAct("read");
  });

  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".filter-chip").forEach((c) => {
        c.classList.remove("active");
        c.setAttribute("aria-selected", "false");
      });
      chip.classList.add("active");
      chip.setAttribute("aria-selected", "true");
      state.filterLang = chip.dataset.filter;
      renderSpineRail();
    });
  });

  $("openPasteModalBtn").addEventListener("click", (e) => openOverlay("pasteModal", e.currentTarget));
  $("openUploadModalBtn").addEventListener("click", (e) => openOverlay("uploadModal", e.currentTarget));

  $("deckSampleBtn").addEventListener("click", loadSampleShelf);
  $("clearHistoryBtn").addEventListener("click", clearLocalShelf);

  $("pasteText").addEventListener("input", () => {
    $("pasteCharCount").textContent = `${$("pasteText").value.length} characters`;
  });
  $("pasteForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("pasteText").value.trim();
    if (text.length < 100) {
      showToast("Please paste at least 100 characters.", true);
      return;
    }
    closeAllOverlays();
    loadPassageOntoDesk({
      id: `custom-${Date.now()}`,
      title: $("pasteTitle").value.trim() || "Pasted Passage",
      author: "Your reading shelf",
      language: $("pasteLang").value,
      category: "Custom Page",
      readMinutes: Math.max(1, Math.round(text.split(/\s+/).length / 180)),
      source: "Pasted text (processed privately; never stored on server).",
      text
    });
  });

  $("chooseDocBtn").addEventListener("click", () => $("docFileInput").click());
  $("docFileInput").addEventListener("change", (e) => handleDocFile(e.target.files?.[0]));
  const dz = $("dropZone");
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    handleDocFile(e.dataTransfer?.files?.[0]);
  });
  $("useDocBtn").addEventListener("click", () => {
    const text = $("docExtractedText").value.trim();
    if (text.length < 80) {
      showToast("Extracted text looks too short.", true);
      return;
    }
    closeAllOverlays();
    loadPassageOntoDesk({
      id: `scan-${Date.now()}`,
      title: "Scanned Book Page",
      author: "Document AI (sarvam-vision-v1)",
      language: $("docLang").value,
      category: "Scanned Page",
      readMinutes: Math.max(1, Math.round(text.split(/\s+/).length / 180)),
      source: "Extracted via Sarvam Document AI.",
      text
    });
  });

  $("drawerScrim").addEventListener("click", closeAllOverlays);
  document.querySelectorAll("[data-close-drawer], [data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", closeAllOverlays);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeOverlay) {
      closeAllOverlays();
    }
  });
});
