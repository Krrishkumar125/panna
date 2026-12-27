import { createChapters } from "./chapters.js";
import { createChecks } from "./checks.js";
import { createLineReader } from "./line-reader.js";
import { WavRecorder, blobToBase64 } from "/audio.js";
import { PASSAGES } from "./classics.js";
import { samplePage, sampleResult, examples } from "./sample.js";
import { read, write, getShelf, storeShelf, localDay, previousCard, recordAttempt, compareAttempts } from "./shelf.js";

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
  passages: PASSAGES,
  filterLang: "all",
  savedOnly: false,
  listLayout: read("panna_list", false) === true,
  act: "home",
  currentPassage: null,
  analysis: null,
  analysisBase: null,
  sessionLang: "en-IN",
  cardResult: null,
  cardResultBase: null,
  cardLang: "en-IN",
  demo: false,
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
        ? lang.nativeName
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
  if (badge) badge.textContent = info.nativeName;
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


// One owner per async activity. Leaving a view invalidates its pending writes,
// including requests that have already reached the server.
const jobs = new Map();

function cancelJob(name) {
  jobs.get(name)?.abort();
  jobs.delete(name);
}

function begin(name) {
  cancelJob(name);
  const controller = new AbortController();
  jobs.set(name, controller);
  return controller.signal;
}

// A small, page-scoped memo. Never persist provider output or replay a grade.
const memo = new Map();
let memoBytes = 0;
function forgetPage() {
  memo.clear();
  memoBytes = 0;
  for (const id of ["lineAudio", "readAudioPlayer", "scriptPreviewAudio", "cardAudioPlayer"]) {
    $(id).removeAttribute("src");
  }
}

async function apiPost(url, payload, signal) {
  signal.throwIfAborted();
  const key = url === "/api/translate" || url === "/api/tts" ? url + JSON.stringify(payload) : "";
  if (key && memo.has(key)) {
    const hit = memo.get(key);
    memo.delete(key);
    memo.set(key, hit);
    return { ...hit.data, cached: true, latencyMs: 0 };
  }
  if (!navigator.onLine) throw new Error("Offline. Try a quick check or reconnect for live coaching.");
  const res = await fetch(url, {
    method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  signal.throwIfAborted();
  if (!res.ok || !data.ok) {
    if (data.code === "MISSING_API_KEY" || res.status === 402 || data.code === "DAILY_BUDGET_GUARD") {
      throw new Error("Live coaching is unavailable. Try Quick check on the reading page.");
    }
    throw new Error(data.error || "No response from the coach. Please try again.");
  }
  if (key && (data.audioBase64 || data.translated?.every(t => typeof t === "string" && t.trim()))) {
    const bytes = 2 * (key.length + (data.audioBase64?.length || JSON.stringify(data).length));
    if (bytes <= 4000000) {
      if (memo.has(key)) memoBytes -= memo.get(key).bytes;
      memo.set(key, {data, bytes});
      memoBytes += bytes;
      while (memoBytes > 4000000 || memo.size > 16) {
        const first = memo.keys().next().value;
        memoBytes -= memo.get(first).bytes;
        memo.delete(first);
      }
    }
  }
  return data;
}

function stopAudio() {
  cancelJob("audio");
  clearTimeout(previewStopTimer);
  for (const player of document.querySelectorAll("audio")) player.pause();
  for (const id of ["scriptPreviewBtn", "playSummaryBtn", "playPromptBtn", "playFeedbackBtn", "sourceListen", "targetListen"]) {
    $(id).classList.remove("playing", "loading");
    $(id).disabled = false;
  }
  stopCardAudio();
}

function setAct(next) {
  if (next !== "home" && !state.currentPassage) return;
  if (next === "mirror" && !state.cardResult) return;
  for (const key of jobs.keys()) cancelJob(key);
  stopAudio();
  resetRecorder();
  state.act = next;
  document.body.dataset.act = next;
  const home = next === "home", reading = next === "read", speaking = next === "recall", mirror = next === "mirror";
  $("home").hidden = $("spineShelf").hidden = !home;
  $("readerNav").hidden = $("bookWrapper").hidden = home;
  document.querySelector(".act-rail").hidden = home;
  document.querySelector(".reader-tools").hidden = !reading;
  document.querySelector(".folio-head").hidden = speaking;
  document.querySelector(".silk-ribbon").hidden = speaking;
  $("pageSurface").hidden = speaking;
  $("pageSurface").inert = speaking;
  $("vellumCurtain").hidden = !speaking;
  $("vellumCurtain").setAttribute("aria-hidden", String(!speaking));
  $("readTextWrap").hidden = $("act1Actions").hidden = !reading;
  $("mirrorTextWrap").hidden = $("mirrorDeck").hidden = $("technical").hidden = !mirror;
  $("scriptRibbon").hidden = !reading || state.demo;
  $("analysisReady").hidden = !reading || !state.analysis;
  $("sampleMode").hidden = !(reading && state.demo);
  $("lineBar").hidden = $("quickEnd").hidden = $("selfCheckBtn").hidden = state.demo;
  $("prepareBtn").hidden = state.demo;
  $("prepareBtn").disabled = false;
  $("prepareBtn").textContent = state.analysis ? "Show summary" : "Prepare a summary";
  $("closePageBtn").querySelector("span").textContent = state.demo ? "See a sample answer" : "Close page & recall";
  $("mirrorSampleBadge").hidden = !(mirror && state.demo);
  $("globalLangSelect").disabled = state.demo && !home;
  $("voiceTools").hidden = state.demo;
  $("sampleRecall").hidden = !state.demo;
  $("previewMirrorBtn").hidden = $("instantDemoFromRecallBtn").hidden = state.demo || state.currentPassage?.id !== samplePage.id;
  $("fillSampleBtn").hidden = state.demo || !examples[state.currentPassage?.id];
  $("answerEditor").hidden = state.demo;
  $("sampleText").hidden = !state.demo;
  $("selfCheckBtn").disabled = $("scoreBtn").disabled = $("discard").disabled = false;
  $("scoreBtn").querySelector("span").textContent = state.demo ? "Reveal sample results" : "Check my recall";
  $("recallPromptBanner").textContent = state.demo ?
    (state.demoRetry ? "What did the reader add?" : "What did this reader remember?") :
    (state.analysisLang === state.sessionLang && state.analysis?.recallPrompt) ||
    getLangInfo(state.sessionLang).prompt || SCRIPT_PREVIEW_LINES[state.sessionLang];
  $("cardLangSelect").disabled = false;
  $("cardLangSelect").hidden = state.demo;
  $("technical").open = false;
  if (!reading) focusMode(false);
  if (!reading || state.demo) stopGuide();
  if (reading && !state.demo) $("guideToggle").hidden = !$("readText").querySelector(".read-line");
  document.querySelectorAll(".act-step").forEach(btn => {
    const target = btn.dataset.actTarget;
    btn.classList.toggle("active", target === next);
    btn.classList.toggle("done", ["read","recall","mirror"].indexOf(target) < ["read","recall","mirror"].indexOf(next));
    btn.disabled = target === "mirror" && !state.cardResult;
    if (target === next) btn.setAttribute("aria-current", "step");
    else btn.removeAttribute("aria-current");
  });
  if (home) {
    forgetPage();
    lineReader.clear();
    chapters.display(null);
    state.currentPassage = null;
    state.analysis = state.analysisBase = state.cardResult = state.cardResultBase = null;
    $("recallTranscript").value = "";
    $("globalLangSelect").value = state.preferred || "en-IN";
    renderSpineRail();
    updateShelfStats();
  }
  if (speaking && !state.demo && navigator.onLine) voiceOrb.start();
  else voiceOrb.stop();
  window.scrollTo(0, 0);
  const target = home ? "startReading" : reading ? "readTitle" : mirror ? "cardGradeTag" : state.demo ? "scoreBtn" : "recordBtn";
  $(target).focus({ preventScroll: true });
  if (mirror && !state.demo) switchCardLang(state.sessionLang);
  if (reading && state.analysisBase && state.analysisLang !== state.sessionLang) translateAnalysisTo(state.sessionLang);
}

let activeOverlay = null;

function openOverlay(id, triggerBtn) {
  closeAllOverlays();
  if (state.recorder || jobs.has("record")) resetRecorder();
  stopAudio();
  const el = $(id);
  if (!el) return;
  el.hidden = false;
  $("drawerScrim").hidden = false;
  activeOverlay = { id, triggerBtn };
  $("mainDesk").inert = document.querySelector(".topbar").inert = true;
  if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
  if (id === "shelfDrawer") renderDeckView();
  if (id === "stackDrawer" && !evalLoaded) loadEvalSummary();
  const closeBtn = el.querySelector("[data-close-drawer], [data-close-modal]");
  if (closeBtn) closeBtn.focus();
}

function closeAllOverlays() {
  if (activeOverlay?.id === "uploadModal") cancelUpload();
  sampleShelf = null;
  $("mainDesk").inert = document.querySelector(".topbar").inert = false;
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
function computeStreakDays(history, practiceDays = []) {
  const days = new Set([...practiceDays, ...history.map(h => localDay(h.at))]);
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 30; i++) {
    const key = localDay(cursor);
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

function renderWeekDots(history, practiceDays = []) {
  const wrap = $("weekDots");
  if (!wrap) return;
  wrap.innerHTML = "";
  const activeDays = new Set([...practiceDays, ...history.map(h => localDay(h.at))]);
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 6);
  for (let i = 0; i < 7; i++) {
    const key = localDay(cursor);
    const dot = document.createElement("span");
    dot.className = "week-dot" + (activeDays.has(key) ? " active" : "");
    dot.title = key;
    wrap.append(dot);
    cursor.setDate(cursor.getDate() + 1);
  }
}


let sampleShelf = null;
let undoShelf = null;

function updateShelfStats() {
  const shelf = getShelf();
  const { history, deck } = shelf;
  checks.home(shelf);
  const due = deck.filter(c => new Date(c.dueAt) <= Date.now()).length;
  $("topStreakPip").textContent = computeStreakDays(history, shelf.practiceDays) + "d";
  $("dueBadge").hidden = !due;
  $("dueBadge").textContent = due;
  $("resumeRow").hidden = !history.length && !due && !shelf.book;
  $("resumeBook").hidden = !shelf.book;
  $("resumeBook").textContent = shelf.book ? "Resume " + shelf.book.title + " · " + (shelf.book.index+1) + "/" + shelf.book.parts.length + " →" : "";
  $("resumeBtn").hidden = !history.length || Boolean(shelf.book && shelf.pages[history[0].passageId]?.bookId === shelf.book.id);
  $("resumeBtn").textContent = history.length ? "Continue · " + history[0].title + " →" : "";
  $("reviewsBtn").hidden = !due;
  $("reviewsBtn").textContent = "Test from memory · " + due + (due === 1 ? " idea due" : " ideas due");
}

function loadSampleShelf() {
  if (sampleShelf) {
    sampleShelf = null;
    renderDeckView();
    return;
  }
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

  sampleShelf = { history: sampleHistory, deck: sampleDeck };
  renderDeckView();
}

function clearLocalShelf() {
  if (!window.confirm("Remove your reading history, saved pages and review cards from this device?")) return;
  const current = getShelf();
  // Saved bookmarks are not part of what the confirmation lists, so keep them.
  const cleared = { history: [], deck: [], pages: {} };
  if (Array.isArray(current.readLater)) cleared.readLater = current.readLater;
  if (!storeShelf(cleared)) return showToast("Unable to clear this device's shelf.", true);
  undoShelf = current;
  chapters.display(state.currentPassage);
  $("undoClear").hidden = false;
  updateShelfStats();
  renderDeckView();
  renderSpineRail();
}

function reopenShelfPassage(card, blind = false) {
  const page = state.passages.find(p => p.id === card.passageId) || getShelf().pages[card.passageId];
  if (!page) return showToast("This page is no longer available.", true);
  closeAllOverlays();
  loadPassageOntoDesk(page);
  if (!blind) return;
  // Retrieve before rereading. Reuse the previously verified rubric even
  // if a later extraction would put the ideas in a different order.
  const deck = getShelf().deck.filter(c => c.passageId === page.id);
  if (deck.length && deck.every(c => c.evidence && page.text.includes(c.evidence))) {
    state.reviewPoints = deck.map((c, i) => ({ id: "kp_" + (i + 1), point: c.point, evidence: c.evidence }));
  }
  enterRecall();
  $("recallPromptBanner").textContent = "Without rereading, what do you remember from “" + page.title + "”?";
}

function saveSessionToLocal(result) {
  const shelf = getShelf();
  const page = state.currentPassage;
  const previous = shelf.history.find(h => h.passageId === page.id);
  const updated = recordAttempt(shelf, page, result);
  state.comparison = compareAttempts(previous, updated.history[0]);
  state.saved = storeShelf(updated);
  undoShelf = null;
  $("undoClear").hidden = true;
  updateShelfStats();
}

function formatDue(iso) {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Due now";
  const hours = Math.max(1, Math.round(diffMs / 3600000));
  if (hours < 24) return `In ${hours}h`;
  return `In ${Math.round(hours / 24)}d`;
}

function renderDeckView() {
  const { history, deck, practice, practiceDays, book } = sampleShelf || getShelf();
  const isSample = Boolean(sampleShelf);
  $("deckSampleBtn").textContent = isSample ? "Return to my shelf" : "Preview sample shelf";
  $("clearHistoryBtn").hidden = isSample || !(history.length || deck.length || practice?.length || practiceDays?.length || book);
  checks.drawer(isSample);
  $("undoClear").hidden = isSample || !undoShelf;
  const now = Date.now();

  $("statStreak").textContent = String(computeStreakDays(history, practiceDays));
  $("statSessions").textContent = String(history.length);
  const avg = history.length ? Math.round(history.reduce((s, h) => s + (h.percent || 0), 0) / history.length) : 0;
  $("statAvgScore").textContent = `${avg}%`;
  const dueCount = deck.filter((c) => new Date(c.dueAt).getTime() <= now).length;
  $("statDueCards").textContent = String(dueCount);
  $("deckSampleNotice").hidden = !isSample;
  renderWeekDots(history, practiceDays);

  const deckList = $("deckList");
  deckList.innerHTML = "";
  if (deck.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint-text";
    empty.textContent = "No scheduled cards yet. Score a recall session or load the 3-day sample shelf.";
    deckList.append(empty);
  } else {
    const sorted = [...deck].sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
    const seenPassages = new Set();
    for (const card of sorted) {
      if (seenPassages.has(card.passageId)) continue;
      seenPassages.add(card.passageId);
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
      p.textContent = isDue && !isSample ? "Due for a memory check. Try it before rereading." : card.point;
      const recheck = document.createElement("button");
      recheck.type = "button";
      recheck.className = "btn-ghost-link recheck-btn";
      recheck.textContent = isDue ? "Test from memory" : "Open this page";
      recheck.addEventListener("click", () => reopenShelfPassage(card, isDue));
      el.append(head, p);
      if (!isSample) el.append(recheck);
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
let evalLoaded = false;
async function loadEvalSummary() {
  const wrap = $("evalSummaryWrap");
  if (!wrap) return;
  try {
    const res = await fetch("/api/eval");
    const data = await res.json();
    const s = data.eval || data.summary;
    if (!res.ok || !data.ok || !s) throw new Error("Eval pending");
    evalLoaded = true;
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
    wrap.textContent = "Benchmark unavailable. Reopen this panel when connected.";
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
  if (voice) voice.textContent = getLangInfo(state.sessionLang).nativeName;
}

function chooseComfortLanguage(code) {
  stopAudio();
  state.preferred = state.sessionLang = code;
  write("panna_language", code);
  $("globalLangSelect").value = code;
  renderScriptRibbon();
  if (state.act === "home") updateShelfStats();
  if (state.act === "read" && state.analysisBase) translateAnalysisTo(code);
  if (state.act === "mirror" && state.cardResultBase) switchCardLang(code);
  if (state.act === "recall") {
    cancelJob("translate");
    $("recallPromptBanner").textContent = getLangInfo(code).prompt || SCRIPT_PREVIEW_LINES[code];
  }
}

let previewStopTimer;
async function playText(text, language, playerId, button) {
  const audio = $(playerId);
  const wasPlaying = !audio.paused;
  stopAudio();
  if (wasPlaying) {
    if (playerId === "cardAudioPlayer") $("cardAudioMeta").textContent = "Play again";
    return;
  }
  const signal = begin("audio");
  button.disabled = true;
  button.classList.add("loading");
  const isCard = playerId === "cardAudioPlayer";
  if (isCard) $("cardAudioMeta").textContent = "Preparing your recap…";
  try {
    const data = await apiPost("/api/tts", { text, language }, signal);
    signal.throwIfAborted();
    audio.src = "data:" + (data.mimeType || "audio/wav") + ";base64," + data.audioBase64;
    if (playerId === "readAudioPlayer") {
      $("readAudioWrap").hidden = false;
      $("readAudioMeta").textContent = getLangInfo(language).nativeName;
    }
    recordMetric(data.cached ? "Replay" : "Listen", data.model, data.latencyMs, data.cached ? "in memory" : language);
    await audio.play();
    if (signal.aborted) return;
    button.classList.add("playing");
    if (isCard) {
      setMissedPulse(true);
      $("cardAudioMeta").textContent = "Playing · " + getLangInfo(language).nativeName;
    }
    if (playerId === "scriptPreviewAudio") previewStopTimer = setTimeout(stopAudio, 3000);
    audio.onended = () => {
      if (isCard) $("cardAudioMeta").textContent = "Play again";
      stopAudio();
    };
  } catch (err) {
    if (!signal.aborted) {
      if (isCard) $("cardAudioMeta").textContent = "Could not play. Try again.";
      if (playerId === "lineAudio") $("lineStatus").textContent = err.message;
      else showToast(err.message, true);
    }
  } finally {
    if (!signal.aborted) {
      button.disabled = false;
      button.classList.remove("loading");
    }
  }
}

function savedClassics(shelf) {
  return new Set(Array.isArray(shelf.readLater) ? shelf.readLater.filter(id => state.passages.some(p => p.id === id)) : []);
}

function saveClassic(page) {
  const shelf = getShelf();
  const saved = savedClassics(shelf);
  if (saved.has(page.id)) saved.delete(page.id);
  else saved.add(page.id);
  if (!storeShelf({ ...shelf, readLater: [...saved] })) return showToast("Could not update your saved books on this device.", true);
  undoShelf = null;
  $("undoClear").hidden = true;
  renderSpineRail();
  const pin = [...$("spineRail").querySelectorAll(".book-pin")].find(el => el.dataset.id === page.id);
  (pin || $("showSaved")).focus({ preventScroll: true });
  showToast(saved.has(page.id) ? "Saved for later on this device" : "Removed from saved books");
}

function renderSpineRail() {
  const rail = $("spineRail");
  if (!rail) return;
  rail.innerHTML = "";
  const shelf = getShelf(), saved = savedClassics(shelf);
  const list = state.passages.filter(p => (state.filterLang === "all" || p.language === state.filterLang)
    && (!state.savedOnly || saved.has(p.id)));
  $("showSaved").setAttribute("aria-pressed", String(state.savedOnly));
  $("savedCount").textContent = String(saved.size);
  $("listLayout").setAttribute("aria-pressed", String(state.listLayout));
  rail.classList.toggle("list-layout", state.listLayout);
  $("noSaved").hidden = !state.savedOnly || list.length > 0;
  $("savedHint").textContent = saved.size ? "No saved books in this language." : "Use the bookmark on a cover to save it for later.";
  const { history, practice = [] } = shelf;
  list.forEach((p, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.lang = p.language;
    const colorClass = SPINE_COLORS[state.passages.indexOf(p) % SPINE_COLORS.length] || SPINE_COLORS[idx % SPINE_COLORS.length];
    const isActive = state.currentPassage?.id === p.id;
    btn.className = `book-spine ${colorClass}${isActive ? " active" : ""}`;
    btn.setAttribute("aria-pressed", String(isActive));

    const lang = document.createElement("span");
    lang.className = "spine-lang";
    lang.textContent = spineLangLabel(p.language);

    const title = document.createElement("span");
    title.className = "spine-title";
    title.textContent = p.title;

    const author = document.createElement("span");
    author.className = "spine-author";
    author.textContent = p.author;

    const art = document.createElement("span");
    art.className = "cover-art";
    art.setAttribute("aria-hidden", "true");
    const detail = document.createElement("span");
    detail.className = "spine-detail";
    const last = history.find(h => h.passageId === p.id);
    const tried = practice.some(c => c.pageId === p.id && c.seen != null);
    detail.textContent = p.readMinutes + " min" + (last ? " · " + last.percent + "% recall" : tried ? " · Practised" : "");
    btn.append(lang, art, title, author, detail);
    btn.addEventListener("click", () => loadPassageOntoDesk(p));
    const entry = document.createElement("div");
    entry.className = "book-entry";
    const pin = document.createElement("button");
    pin.className = "book-pin";
    pin.type = "button";
    pin.dataset.id = p.id;
    pin.setAttribute("aria-label", "Save for later · " + p.title);
    pin.setAttribute("aria-pressed", String(saved.has(p.id)));
    pin.title = saved.has(p.id) ? "Remove from saved" : "Save for later";
    pin.append($("showSaved").querySelector("svg").cloneNode(true));
    pin.addEventListener("click", () => saveClassic(p));
    entry.append(btn, pin);
    rail.append(entry);
  });
}


function loadPassageOntoDesk(passage, demo = false) {
  forgetPage();
  state.demo = demo;
  state.demoRetry = false;
  state.comparison = null;
  state.reviewPoints = null;
  state.analysisLang = passage.language;
  state.example = false;
  state.currentPassage = passage;
  chapters.display(passage);
  state.analysis = null;
  state.analysisBase = null;
  state.cardResult = null;
  state.cardResultBase = null;

  state.sessionLang = demo ? "en-IN" : state.preferred || passage.language;
  $("readText").lang = $("recallMirrorBody").lang = passage.language;
  state.cardLang = state.sessionLang;


  if ($("globalLangSelect") && state.languages.some((l) => l.code === state.sessionLang)) {
    $("globalLangSelect").value = state.sessionLang;
  }
  if ($("cardLangSelect") && state.languages.some((l) => l.code === state.cardLang)) {
    $("cardLangSelect").value = state.cardLang;
  }
  updateSpeakerBadge(state.cardLang);
  renderScriptRibbon();

  const idx = state.passages.findIndex((p) => p.id === passage.id);
  stopGuide();
  $("pageEmblem").hidden = idx < 0 || demo;
  $("pageEmblem").className = idx >= 0 ? SPINE_COLORS[idx % SPINE_COLORS.length] : "";
  const folioNum = idx >= 0 ? String(idx + 1).padStart(2, "0") : "EX";
  $("folioStamp").textContent = `FOLIO ${folioNum}`;
  $("readCategoryTag").textContent = passage.category || "Selected Page";
  $("readLangTag").textContent = getLangInfo(passage.language).nativeName;
  $("readTimeMeta").textContent = `~${passage.readMinutes || 1} min read`;
  $("ribbonText").textContent = getShortLang(passage.language);
  $("readTitle").textContent = passage.title;
  $("readAuthor").textContent = `${passage.author || "Public-domain edition"}${passage.year ? ` (${passage.year})` : ""}`;

  const textEl = $("readText");
  if (demo) textEl.textContent = passage.text;
  else lineReader.render(passage);
  const isIndic = INDIC_SCRIPT_RE.test(passage.text);
  textEl.classList.toggle("indic-script", isIndic);
  textEl.classList.toggle("drop-cap", !isIndic);


  $("readSource").textContent = passage.source;
  $("recallTranscript").value = "";
  $("readAudioWrap").hidden = true;
  $("sttMeta").textContent = "";
  setAct("read");
}

async function analyse(signal) {
  if (state.analysisBase) return state.analysisBase;
  const { text, title, language } = state.currentPassage;
  const result = await apiPost("/api/analyze", { text, title, language }, signal);
  signal.throwIfAborted();
  state.analysisBase = state.analysis = result;
  state.analysisLang = language;
  recordMetric("Key points", result.model, result.cached ? 0 : result.latencyMs, result.cached ? "cached" : language);
  return result;
}

async function handlePrepare() {
  const signal = begin("prepare");
  const btn = $("prepareBtn");
  btn.disabled = true;
  btn.textContent = "Preparing…";
  try {
    await analyse(signal);
    signal.throwIfAborted();
    await translateAnalysisTo(state.sessionLang);
    if (!signal.aborted) $("analysisReady").scrollIntoView({ block: "nearest" });
  } catch (err) {
    if (!signal.aborted) showToast(err.message, true, 6000);
  } finally {
    if (!signal.aborted) {
      btn.disabled = false;
      btn.textContent = state.analysisBase ? "Show summary" : "Prepare a summary";
    }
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


async function translateAnalysisTo(target) {
  const signal = begin("translate");
  const base = state.analysisBase;
  const source = state.currentPassage.language;
  state.analysis = base;
  state.analysisLang = source;
  renderAnalysis();
  if (target === source) return;
  try {
    const result = await apiPost("/api/translate", {
      sourceLanguage: source, targetLanguage: target, items: [base.summary, base.recallPrompt]
    }, signal);
    signal.throwIfAborted();
    state.analysis = { ...base, summary: result.translated[0], recallPrompt: result.translated[1] };
    state.analysisLang = target;
    renderAnalysis();
    recordMetric("Translate summary", result.model, result.latencyMs, target);
  } catch (e) {
    if (!signal.aborted) showToast("Showing the original summary. " + e.message, true);
  }
}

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
      // Keep the idle orb inexpensive. Use a higher cadence for speech feedback.
      if (now - (this.lastFrame || 0) >= (state.recorder?.recording || state.typingPulse > 0.01 ? 32 : 90)) {
        this.drawFrame(now);
        this.lastFrame = now;
      }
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
        : `rgba(26, 87, 78, ${(rp.alpha * 0.7).toFixed(3)})`;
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
      isDark ? "rgba(115, 204, 179, 0.20)" : "rgba(26, 87, 78, 0.15)"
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
      isRecording ? "rgba(233, 108, 47, 0.36)" : (isDark ? "rgba(233, 108, 47, 0.22)" : "rgba(26, 87, 78, 0.18)")
    );
  }
}

const voiceOrb = new VoiceOrb($("voiceOrbCanvas"));

function dropClip() {
  const player = $("playback");
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute("src");
  $("clip").hidden = true;
}

function idleRecorder() {
  clearInterval(state.recordInterval);
  $("selfCheckBtn").disabled = $("recordBtn").disabled = $("scoreBtn").disabled = $("recallTranscript").disabled = $("fillSampleBtn").disabled = false;
  $("cancelRecording").hidden = true;
  $("recordBtn").classList.remove("recording");
  $("recordBtn").setAttribute("aria-label", "Start speaking your recall");
  $("recordBtnLabel").textContent = $("clip").hidden ? "Tap to speak" : "Tap to record again";
  $("recordTimer").textContent = "0:30";
  $("recordHint").textContent = "Up to 30 seconds. Audio goes to Sarvam for transcription.";
  $("countdown").style.removeProperty("--sweep");
  state.recorder = null;
}

function resetRecorder() {
  cancelJob("record");
  state.recorder?.cancel();
  dropClip();
  idleRecorder();
}

async function startRecording() {
  if (state.recorder || state.act !== "recall" || state.demo || $("scoreBtn").disabled) return;
  stopAudio();
  dropClip();
  const signal = begin("record");
  const recorder = new WavRecorder({
    maxSeconds: 30, onLevel: level => voiceOrb.setLevel(level),
    onMaxReached: () => { if (!signal.aborted) finishRecording(); }
  });
  state.recorder = recorder;
  state.recordLang = state.sessionLang;
  $("selfCheckBtn").disabled = $("recordBtn").disabled = $("scoreBtn").disabled = $("recallTranscript").disabled = $("fillSampleBtn").disabled = true;
  $("recordBtnLabel").textContent = "Waiting for microphone…";
  $("cancelRecording").hidden = false;
  try {
    await recorder.start();
    if (signal.aborted) return;
    $("recordBtn").disabled = false;
    $("recordBtn").classList.add("recording");
    $("recordBtn").setAttribute("aria-label", "Stop recording");
    $("recordBtnLabel").textContent = "Listening · tap to stop";
    const start = performance.now();
    state.recordInterval = setInterval(() => {
      const left = Math.max(0, 30 - (performance.now() - start) / 1000);
      $("recordTimer").textContent = "0:" + String(Math.ceil(left)).padStart(2, "0");
      $("countdown").style.setProperty("--sweep", (360 - left * 12) + "deg");
      if (left <= 5) $("recordHint").textContent = "Finish your thought. Almost there!";
    }, 100);
  } catch {
    if (signal.aborted) return;
    resetRecorder();
    $("recallTranscript").focus();
    showToast("No microphone access. Type your answer, or enable microphone access and try again.", true, 6000);
  }
}

async function finishRecording() {
  if (!state.recorder?.recording) return;
  const signal = jobs.get("record").signal;
  clearInterval(state.recordInterval);
  $("recordBtn").disabled = true;
  $("recordBtn").classList.remove("recording");
  $("recordBtnLabel").textContent = "Transcribing…";
  try {
    const blob = await state.recorder.stop();
    signal.throwIfAborted();
    if (!blob || blob.size < 3200) throw new Error("Recording too short. Try again.");
    $("playback").src = URL.createObjectURL(blob);
    $("clip").hidden = false;
    const data = await apiPost("/api/transcribe", {
      audioBase64: await blobToBase64(blob),
      languageCode: state.recordLang, keyterms: state.analysisBase?.keyterms || []
    }, signal);
    signal.throwIfAborted();
    if (!data.transcript?.trim()) throw new Error("No words detected. Record again or type below.");
    $("recallTranscript").value = data.transcript;
    state.example = false;
    $("sttMeta").textContent = "Review or edit your transcript before scoring.";
    recordMetric("Transcribe", data.model, data.latencyMs, data.languageCode);
  } catch (e) {
    if (!signal.aborted) showToast(e.message, true, 6000);
  } finally {
    if (!signal.aborted) {
      cancelJob("record");
      idleRecorder();
    }
  }
}

function enterRecall({ retry = false, add = false } = {}) {
  if (state.demo) {
    $("sampleTip").textContent = state.demoRetry
      ? "Notice the last sentence. Find its connection to the poem."
      : "Read this example, then compare it with the poem. Nothing is saved.";
    $("sampleText").textContent = sampleResult(state.demoRetry).transcript;
  } else if (retry) {
    $("recallTranscript").value = add ? state.cardResult.transcript + " " : "";
    if (!add) state.example = false;
  }
  $("sttMeta").textContent = "";
  setAct("recall");
  if (add) {
    $("recallPromptBanner").textContent = state.cardResult.followUp.followUpQuestion;
    $("recallTranscript").focus();
  }
}

async function handleScore() {
  if (state.act !== "recall" || $("scoreBtn").disabled || (!navigator.onLine && !state.demo)) return;
  if (state.demo) {
    const result = sampleResult(state.demoRetry);
    if (state.demoRetry) {
      const first = sampleResult().summary.overallPercent;
      state.comparison = { before: first, delta: result.summary.overallPercent - first, recovered: 1 };
    }
    showResult(result);
    return;
  }
  const transcript = $("recallTranscript").value.trim();
  if (transcript.length < 8) return showToast("Tell me a little more. Try a full sentence.", true);
  const signal = begin("score");
  stopAudio();
  const controls = ["scoreBtn", "recordBtn", "fillSampleBtn", "recallTranscript", "discard", "selfCheckBtn"];
  controls.forEach(id => $(id).disabled = true);
  const label = $("scoreBtn").querySelector("span");
  const start = performance.now();
  try {
    label.textContent = "Finding key ideas…";
    const analysis = state.reviewPoints ? { keyPoints: state.reviewPoints } : await analyse(signal);
    signal.throwIfAborted();
    const page = state.currentPassage;
    const { deck } = getShelf();
    const keyPoints = analysis.keyPoints.map(kp => {
      const prev = previousCard(deck, page.id, kp);
      return prev ? { ...kp, prevSchedule: { reps: prev.reps, intervalDays: prev.intervalDays, ease: prev.ease } } : kp;
    });
    label.textContent = "Checking your recall…";
    const data = await apiPost("/api/recall/score", {
      text: page.text, language: page.language, transcript, keyPoints, includeFollowUp: true
    }, signal);
    signal.throwIfAborted();
    if (!state.example) saveSessionToLocal(data);
    else state.comparison = null;
    recordMetric("Check to result", data.model, Math.round(performance.now() - start), "including preparation and follow-up");
    showResult({ ...data, transcript });
  } catch (e) {
    if (!signal.aborted) showToast(e.message, true, 7000);
  } finally {
    if (!signal.aborted) {
      controls.forEach(id => $(id).disabled = false);
      label.textContent = "Check my recall";
    }
  }
}

function showResult(result) {
  state.cardResult = state.cardResultBase = result;
  state.cardLang = state.currentPassage.language;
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
    if (s.keyPointIds?.length) {
      span.tabIndex = 0;
      span.setAttribute("role", "button");
      span.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          span.click();
        }
      });
    }
    span.className = `mirror-sent ${s.verdict}`;
    span.textContent = s.text;
    if (s.verdict !== "neutral") {
      span.style.setProperty("--hl-delay", `${sweepIdx * 170}ms`);
      sweepIdx++;
      span.title = s.verdict + " · Show this idea";
      span.setAttribute("aria-label", s.verdict + ": " + s.text);
    }
    if (s.keyPointIds?.length > 0) {
      span.addEventListener("click", () => {
        const target = document.getElementById(`kp-card-${s.keyPointIds[0]}`);
        if (target) {
          target.focus({ preventScroll: true });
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

  const needs = r.items.filter(i => i.evaluation.verdict !== "recalled")
    .sort((a,b) => a.evaluation.percent - b.evaluation.percent);
  const focus = needs[0] || r.items[0];
  $("cardGradeTag").textContent = s.recalledCount === s.total ? "Every idea recalled" :
    s.recalledCount + " of " + s.total + " ideas recalled";
  $("cardSampleNote").hidden = !state.demo;
  $("mirrorSampleBadge").hidden = !state.demo;
  $("focusLabel").textContent = needs.length ? "REVISIT THIS IDEA" : "A THOUGHT TO KEEP";
  $("focusPoint").textContent = focus.point;
  checks.focusItem(focus);
  $("focusPoint").lang = state.cardLang;
  $("cardLangSelect").value = state.cardLang;
  $("cardLangSelect").hidden = $("missedAudioBar").hidden = $("answerFollowUp").hidden = state.demo;
  $("playFeedbackBtn").disabled = false;
  $("cardAudioMeta").textContent = "Listen in " + getLangInfo(state.cardLang).nativeName;
  $("recapLabel").textContent = needs.length ? "Hear what to revisit" : "Hear the key ideas";
  $("playFeedbackBtn").setAttribute("aria-label", $("recapLabel").textContent);
  updateSpeakerBadge(state.cardLang);
  $("savedState").textContent = state.demo ? "Illustrative scores · No shelf changes" :
    state.example ? "Example answer · Not saved" :
    state.saved ? "Saved on this device · Review scheduled" : "Could not save. Check browser storage.";
  $("retryRecallBtn").textContent = state.demo ? state.demoRetry ? "Read for myself" : "See the second attempt" : "Try again";
  $("saveShelfBtn").hidden = state.demo;
  const diff = state.comparison;
  $("comparison").hidden = !diff;
  if (diff) {
    $("comparison").textContent = diff.before + "% → " + s.overallPercent + "% · " +
      (diff.delta > 0 ? "+" : "") + diff.delta + " points" +
      (diff.recovered ? " · " + diff.recovered + (diff.recovered === 1 ? " idea recovered" : " ideas recovered") : "");
  }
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
  $("cardLatencyMeta").textContent = state.demo
    ? "Scripted example with illustrative Prism probabilities. No live evaluation or recheck was run."
    : `hybrid router | sarvam-prism: ${r.prismLatencyMs ?? r.latencyMs ?? 0} ms${escalated ? ` + 105B re-grade: ${r.escalationLatencyMs || 0} ms` : ""} | ${escalated} of ${r.items.length} lines escalated (topProb < 0.65)`;

  stopCardAudio();
  renderRecallMirror(r.highlights || r.sentenceMap);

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
    const uncertain = !state.demo && Boolean(ev.uncertain || topProb < 0.65);

    const card = document.createElement("div");
    card.tabIndex = -1;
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
    point.lang = state.cardLang;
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
    const detail = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Scoring details";
    detail.append(summary, bar, legend);
    card.append(detail);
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
  const signal = begin("translate");
  const base = state.cardResultBase;
  const source = state.currentPassage.language;
  $("cardLangSelect").value = targetLang;
  if (targetLang === state.cardLang) {
    $("playFeedbackBtn").disabled = false;
    $("cardAudioMeta").textContent = "Listen in " + getLangInfo(targetLang).nativeName;
    return;
  }
  if (targetLang === source) {
    state.cardLang = source;
    state.cardResult = base;
    renderRecallCard();
    return;
  }
  $("playFeedbackBtn").disabled = true;
  $("cardAudioMeta").textContent = "Translating to " + getLangInfo(targetLang).nativeName + "…";
  try {
    const items = base.items.map(i => i.point);
    if (base.followUp) items.push(base.followUp.encouragement, base.followUp.followUpQuestion, base.followUp.rereadTip);
    const data = await apiPost("/api/translate", { sourceLanguage: source, targetLanguage: targetLang, items }, signal);
    signal.throwIfAborted();
    const n = base.items.length;
    if (data.translated.length !== items.length || data.translated.slice(0,n).some(t => !t)) throw new Error("Incomplete translation");
    state.cardLang = targetLang;
    state.cardResult = {
      ...base,
      items: base.items.map((item, idx) => ({ ...item, point: data.translated[idx] })),
      followUp: base.followUp ? { encouragement: data.translated[n], followUpQuestion: data.translated[n+1], rereadTip: data.translated[n+2] } : null
    };
    renderRecallCard();
    recordMetric("Translate feedback", data.model, data.latencyMs, targetLang);
  } catch (e) {
    if (signal.aborted) return;
    $("cardLangSelect").value = state.cardLang;
    $("playFeedbackBtn").disabled = false;
    $("cardAudioMeta").textContent = "Listen in " + getLangInfo(state.cardLang).nativeName;
    showToast("Keeping the current feedback. " + e.message, true);
  }
}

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



function cancelUpload() {
  cancelJob("upload");
  $("docPreviewWrap").hidden = true;
  $("docLang").disabled = false;
  $("docFileInput").value = $("docExtractedText").value = $("docStatus").textContent = "";
}

async function handleDocFile(file) {
  if (!file) return;
  cancelUpload();
  if (!["application/pdf","image/jpeg","image/png"].includes(file.type)) {
    showToast("Choose a PDF, JPG or PNG.", true);
    return;
  }
  const signal = begin("upload");
  if (file.size > 8 * 1024 * 1024) {
    showToast("File exceeds 8 MB limit.", true);
    return;
  }
  const status = $("docStatus");
  status.textContent = `Submitting "${file.name}" to Sarvam Document AI...`;
  try {
    const fileBase64 = await blobToBase64(file);
    signal.throwIfAborted();
    const language = $("docLang").value;
    $("docLang").disabled = true;
    const submitted = await apiPost("/api/doc/submit", {
      fileBase64,
      filename: file.name,
      mimeType: file.type || "application/pdf",
      language
    }, signal);
    const startMs = Date.now();
    let result = null;
    for (let attempt = 1; attempt <= 14; attempt++) {
      status.textContent = "Reading your scan… " + (attempt * 5) + " of 70 seconds";
      await new Promise((r) => setTimeout(r, 5000));
      signal.throwIfAborted();
      const res = await fetch(`/api/doc/status/${encodeURIComponent(submitted.jobId)}`, { signal });
      const data = await res.json();
      signal.throwIfAborted();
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
    if (signal.aborted) return;
    $("docLang").disabled = false;
    status.textContent = err.message;
  }
}

// ---------- Bootstrap & Event Wiring ----------


// Reading position stays in memory. No passage text is copied to storage.
let guideIndex = -1;
function stopGuide() {
  $("readText").querySelector(".guided")?.classList.remove("guided");
  $("guideDock").hidden = true;
  $("guideToggle").setAttribute("aria-pressed", "false");
  document.body.classList.remove("guiding");
  guideIndex = -1;
}

function followLine(index, scroll = true) {
  const lines = $("readText").querySelectorAll(".read-line");
  if (!lines.length) return;
  lines[guideIndex]?.classList.remove("guided");
  guideIndex = Math.max(0, Math.min(index, lines.length - 1));
  const line = lines[guideIndex];
  $("readText").querySelector('[tabindex="0"]')?.setAttribute("tabindex", "-1");
  line.tabIndex = 0;
  line.classList.add("guided");
  $("guideCount").textContent = "Line " + (guideIndex + 1) + " of " + lines.length;
  $("guideMeter").max = lines.length;
  $("guideMeter").value = guideIndex + 1;
  $("guideBack").disabled = guideIndex === 0;
  $("guideNext").disabled = guideIndex === lines.length - 1;
  if (scroll) line.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

onClick("guideToggle", () => {
  if (guideIndex >= 0) return stopGuide();
  const lines = [...$("readText").querySelectorAll(".read-line")];
  if (!lines.length) return;
  $("guideDock").hidden = false;
  $("guideToggle").setAttribute("aria-pressed", "true");
  document.body.classList.add("guiding");
  followLine(Math.max(0, lines.findIndex(line => line.tabIndex === 0)));
  $("guideLook").focus({ preventScroll: true });
});
onClick("guideBack", () => followLine(guideIndex - 1));
onClick("guideNext", () => followLine(guideIndex + 1));
onClick("guideLook", () => $("readText").querySelector(".guided")?.click());
onClick("guideOff", () => {
  const current = $("readText").querySelector(".guided");
  stopGuide();
  current?.focus({ preventScroll: true });
});
$("guideDock").addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight", "Escape"].includes(e.key)) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape") return $("guideOff").click();
  followLine(guideIndex + (e.key === "ArrowRight" ? 1 : -1));
});
$("readText").addEventListener("focusin", e => {
  if (guideIndex >= 0 && e.target.classList.contains("read-line")) {
    followLine([...$("readText").querySelectorAll(".read-line")].indexOf(e.target), false);
  }
});

function focusMode(active) {
  document.body.classList.toggle("focus", active);
  $("focus").setAttribute("aria-pressed", String(active));
  $("focus").textContent = active ? "Exit focus" : "Focus";
}

function setSize(value) {
  state.size = Math.max(16, Math.min(28, Number(value) || 20));
  document.body.style.setProperty("--reader-size", state.size + "px");
  write("panna_size", state.size);
}

function setSpacing(wide) {
  document.body.classList.toggle("wide", wide);
  $("leading").setAttribute("aria-pressed", String(wide));
  write("panna_spacing", wide);
}

function applyTheme(dark) {
  document.body.classList.toggle("dark", dark);
  $("themeToggleBtn").setAttribute("aria-pressed", String(dark));
  write("panna_dark", dark);
}

function boot() {
  populateLanguageSelects();
  state.preferred = read("panna_language", null);
  if (!state.languages.some(l => l.code === state.preferred)) state.preferred = null;
  state.sessionLang = state.preferred || "en-IN";
  $("globalLangSelect").value = state.sessionLang;
  applyTheme(read("panna_dark", false));
  setSize(read("panna_size", 20));
  setSpacing(read("panna_spacing", false));
  renderSpineRail();
  updateShelfStats();
  $("startReading").disabled = $("walkthrough").disabled = false;
  $("bootStatus").hidden = true;
  updateConnectivity();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      $("offlineBar").textContent = "Offline library could not be set up. You can still read online.";
      $("offlineBar").hidden = false;
    });
  }
  if (navigator.onLine) fetch("/api/languages").then(r => r.json()).then(data => {
    if (data.ok && data.languages?.length) state.languages = data.languages;
  }).catch(() => { /* Bundled catalogue and sample remain available. */ });
}

function launchSample() {
  loadPassageOntoDesk(samplePage, true);
}

function onClick(id, action) {
  $(id).addEventListener("click", action);
}

const chapters = createChapters({
  open: loadPassageOntoDesk, refresh: updateShelfStats, show: showToast,
  changed() { undoShelf = null; $("undoClear").hidden = true; }
});
const checks = createChecks({
  chapters,
  state, openPage: loadPassageOntoDesk, closeOverlays: closeAllOverlays, updateShelf: updateShelfStats,
  resetRecorder, stopAudio, onSave() { undoShelf = null; $("undoClear").hidden = true; }
});
const lineReader = createLineReader({
  state, post: apiPost, play: playText, stopAudio, getLangInfo, recordMetric, toggleCard: checks.toggleCard
});

function updateConnectivity() {
  $("offlineBar").hidden = navigator.onLine;
  document.body.classList.toggle("offline", !navigator.onLine);
  $("openUploadModalBtn").disabled = !navigator.onLine;
}
window.addEventListener("online", updateConnectivity);
window.addEventListener("offline", updateConnectivity);
window.addEventListener("storage", e => {
  if (e.key !== "panna_shelf_v2" && e.key !== null) return;
  undoShelf = null;
  updateShelfStats();
  if (state.act === "home") renderSpineRail();
  else chapters.display(state.currentPassage);
  if (activeOverlay?.id === "shelfDrawer") renderDeckView();
});
onClick("walkthrough", launchSample);
onClick("previewMirrorBtn", launchSample);
onClick("instantDemoFromRecallBtn", launchSample);
onClick("resumeBtn", () => {
  const last = getShelf().history[0];
  if (last) reopenShelfPassage(last);
});
for (const id of ["navHomeBtn","libraryBtn"]) onClick(id, () => setAct("home"));
onClick("larger", () => setSize(state.size + 2));
onClick("smaller", () => setSize(state.size - 2));
onClick("leading", () => setSpacing(!document.body.classList.contains("wide")));
onClick("focus", () => focusMode(!document.body.classList.contains("focus")));
onClick("themeToggleBtn", () => applyTheme(!document.body.classList.contains("dark")));
onClick("reviewsBtn", () => {
  const due = getShelf().deck.filter(card => Date.parse(card.dueAt) <= Date.now()).sort((a,b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  if (due.length) reopenShelfPassage(due[0], true);
  else updateShelfStats();
});
for (const id of ["openShelfBtn","saveShelfBtn"]) onClick(id, e => openOverlay("shelfDrawer", e.currentTarget));
onClick("openStackBtn", e => openOverlay("stackDrawer", e.currentTarget));
onClick("scriptPreviewBtn", e => playText(SCRIPT_PREVIEW_LINES[state.sessionLang], state.sessionLang, "scriptPreviewAudio", e.currentTarget));
for (const id of ["globalLangSelect","cardLangSelect"]) $(id).addEventListener("change", e => chooseComfortLanguage(e.target.value));
document.querySelectorAll(".act-step").forEach(btn => btn.addEventListener("click", () => {
  const target = btn.dataset.actTarget;
  if (state.act === target) return;
  if (target === "recall") enterRecall();
  else setAct(target);
}));
onClick("closePageBtn", () => enterRecall());
onClick("prepareBtn", handlePrepare);
onClick("playSummaryBtn", e => playText(state.analysis.summary, state.analysisLang, "readAudioPlayer", e.currentTarget));
onClick("playPromptBtn", e => playText(state.analysis.recallPrompt, state.analysisLang, "readAudioPlayer", e.currentTarget));
onClick("backToReadBtn", () => setAct("read"));
onClick("recordBtn", () => state.recorder?.recording ? finishRecording() : startRecording());
onClick("cancelRecording", resetRecorder);
onClick("discard", () => {
  resetRecorder();
  $("recallTranscript").value = $("sttMeta").textContent = "";
});
window.addEventListener("pagehide", () => {
  resetRecorder();
  stopAudio();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state.recorder) resetRecorder();
  if (!document.hidden && state.act === "home") updateShelfStats();
});
$("recallTranscript").addEventListener("input", () => {
  state.typingPulse = Math.min(0.45, state.typingPulse + 0.14);
  if (!$("recallTranscript").value) state.example = false;
});
$("recallTranscript").addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    handleScore();
  }
});
onClick("fillSampleBtn", () => {
  state.example = true;
  $("recallTranscript").value = examples[state.currentPassage.id];
  $("sttMeta").textContent = "Example · Live scoring, no shelf changes. Clear to use your own answer.";
});
onClick("scoreBtn", handleScore);
onClick("playFeedbackBtn", e => {
  const items = state.cardResult.items;
  const gaps = items.filter(i => i.evaluation.verdict !== "recalled");
  const text = (gaps.length ? gaps : items).map(i => i.point).join(" ");
  playText(text, state.cardLang, "cardAudioPlayer", e.currentTarget);
});
$("cardAudioPlayer").addEventListener("timeupdate", e => {
  const player = e.target;
  if (player.duration > 0) $("audioProgressFill").style.width = (100 * player.currentTime / player.duration) + "%";
});
onClick("retryRecallBtn", () => {
  if (state.demo && state.demoRetry) return loadPassageOntoDesk(samplePage);
  if (state.demo) state.demoRetry = true;
  enterRecall({ retry: true });
});
onClick("answerFollowUp", () => enterRecall({ retry: true, add: true }));
onClick("newPassageBtn", () => setAct("read"));
onClick("viewSource", () => {
  $("readTitle").focus({ preventScroll: true });
  $("bookWrapper").scrollIntoView({ block: "start" });
});
onClick("undoClear", () => {
  if (!undoShelf || getShelf().history.length || getShelf().practice?.length) return;
  if (!storeShelf(undoShelf)) return showToast("Could not restore. Check device storage.", true);
  undoShelf = null;
  chapters.display(state.currentPassage);
  renderDeckView();
  renderSpineRail();
  updateShelfStats();
});

onClick("showSaved", () => { state.savedOnly = !state.savedOnly; renderSpineRail(); });
onClick("listLayout", () => {
  state.listLayout = !state.listLayout;
  write("panna_list", state.listLayout);
  renderSpineRail();
});
onClick("allBooks", () => {
  state.savedOnly = false;
  const all = document.querySelector('.filter-chip[data-filter="all"]');
  all.click();
  all.focus();
});
document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.remove("active");
      c.setAttribute("aria-pressed", "false");
    });
    chip.classList.add("active");
    chip.setAttribute("aria-pressed", "true");
    state.filterLang = chip.dataset.filter;
    renderSpineRail();
  });
});

$("openPasteModalBtn").addEventListener("click", (e) => openOverlay("pasteModal", e.currentTarget));
$("openUploadModalBtn").addEventListener("click", (e) => openOverlay("uploadModal", e.currentTarget));

$("deckSampleBtn").addEventListener("click", loadSampleShelf);
$("clearHistoryBtn").addEventListener("click", clearLocalShelf);

$("pasteText").addEventListener("input", () => {
  const n = $("pasteText").value.length;
  $("pasteCharCount").textContent = n + " characters" + (n > 1650 ? " · Reads in short sections" : "");
});
$("pasteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("pasteText").value.trim();
  if (text.length < 100 || text.length > 60000) {
    showToast("Please paste 100 to 60,000 characters.", true);
    return;
  }
  closeAllOverlays();
  chapters.bring({
    id: `custom-${Date.now()}`,
    title: $("pasteTitle").value.trim() || "Pasted Passage",
    author: "Your reading shelf",
    language: $("pasteLang").value,
    category: "Custom Page",
    readMinutes: Math.max(1, Math.round(text.split(/\s+/).length / 180)),
    source: "Your page · AI features send text to Sarvam. Scored pages are saved on this device.",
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
  if (text.length < 80 || text.length > 60000) {
    showToast("Choose between 80 and 60,000 characters from the scan.", true);
    return;
  }
  closeAllOverlays();
  chapters.bring({
    id: `scan-${Date.now()}`,
    title: "Scanned Book Page",
    author: "Document AI (sarvam-vision-v1)",
    language: $("docLang").value,
    category: "Scanned Page",
    readMinutes: Math.max(1, Math.round(text.split(/\s+/).length / 180)),
    source: "Sarvam Document AI · Scored sections and bookmarks are saved on this device.",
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

document.addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]")) return;
  if (e.key === "Escape" && !activeOverlay) focusMode(false);
  if (e.key !== "Tab" || !activeOverlay) return;
  const controls = [...$(activeOverlay.id).querySelectorAll("button,input,textarea,select,a[href],summary")]
    .filter(el => !el.disabled && el.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (e.shiftKey && document.activeElement === first || !e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
});

boot();
