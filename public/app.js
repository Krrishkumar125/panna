import { WavRecorder, blobToBase64 } from "/audio.js";

const STORAGE_KEY_HISTORY = "panna_history_v1";
const STORAGE_KEY_DECK = "panna_deck_v1";
const STORAGE_KEY_SAMPLE = "panna_sample_shelf_v1";
const STORAGE_KEY_THEME = "panna_theme_v1";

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
  currentPassage: null,
  analysis: null,
  analysisBase: null,
  sessionLang: "en-IN",
  cardResult: null,
  cardResultBase: null,
  cardLang: "en-IN",
  recorder: null,
  recordStartedAt: 0,
  recordInterval: null,
  waveHistory: new Array(48).fill(0.04),
  metrics: []
};

const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false, duration = 3500) {
  const el = $("statusToast");
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, duration);
}

function getLangLabel(code) {
  const found = state.languages.find((l) => l.code === code);
  return found ? `${found.nativeName} (${found.name})` : code;
}

function populateLanguageSelects() {
  const ids = ["pasteLang", "docLang", "sessionLangSelect", "cardLangSelect"];
  for (const id of ids) {
    const sel = $(id);
    if (!sel) continue;
    sel.innerHTML = "";
    for (const lang of state.languages) {
      const opt = document.createElement("option");
      opt.value = lang.code;
      opt.textContent = `${lang.nativeName} - ${lang.name} (${lang.code})`;
      sel.append(opt);
    }
  }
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
    wrap.textContent = "Complete a session step to inspect real latency per Sarvam model.";
    return;
  }
  wrap.innerHTML = "";
  const list = document.createElement("div");
  list.style.display = "grid";
  list.style.gap = "6px";
  list.style.marginTop = "8px";
  for (const m of state.metrics) {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.justifyContent = "space-between";
    row.style.gap = "12px";
    row.style.padding = "7px 10px";
    row.style.background = "var(--surface-soft)";
    row.style.borderRadius = "8px";
    row.style.fontSize = "13px";
    const left = document.createElement("span");
    left.textContent = `${m.step} (${m.model})${m.detail ? " - " + m.detail : ""}`;
    const right = document.createElement("strong");
    right.textContent = `${m.latencyMs} ms`;
    row.append(left, right);
    list.append(row);
  }
  wrap.append(list);
}

async function apiPost(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Invalid server response" }));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  }
  return data;
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((v) => {
    const match = v.id === `view-${viewName}`;
    v.hidden = !match;
    v.classList.toggle("active", match);
  });
  document.querySelectorAll(".nav-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.view === viewName);
  });

  const inSession = ["read", "recall", "card"].includes(viewName);
  $("stepBar").hidden = !inSession;
  if (inSession) {
    const order = ["read", "recall", "card"];
    const activeIdx = order.indexOf(viewName);
    document.querySelectorAll(".step-item").forEach((el) => {
      const idx = order.indexOf(el.dataset.step);
      el.classList.toggle("active", idx === activeIdx);
      el.classList.toggle("done", idx < activeIdx);
    });
  }

  if (viewName === "deck") renderDeckView();
  if (viewName === "stack") loadEvalSummary();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- LocalStorage Shelf, Streak & 1d/3d/7d Queue ----------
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
    // Ignore storage quota errors
  }
}

function computeStreakDays(history) {
  if (!Array.isArray(history) || history.length === 0) return 0;
  const days = new Set(
    history.map((h) => new Date(h.at).toISOString().slice(0, 10))
  );
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 60; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (days.has(key)) {
      streak += 1;
    } else if (i === 0) {
      // Allow streak to continue if yesterday was logged
    } else {
      break;
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

function updateShelfStats() {
  const history = loadJson(STORAGE_KEY_HISTORY, []);
  const deck = loadJson(STORAGE_KEY_DECK, []);
  const isSample = localStorage.getItem(STORAGE_KEY_SAMPLE) === "1";
  const now = Date.now();
  const dueCount = deck.filter((c) => new Date(c.dueAt).getTime() <= now).length;
  const streak = computeStreakDays(history);

  $("homeStreak").textContent = String(streak);
  $("homePages").textContent = String(history.length);
  $("homeDue").textContent = String(dueCount);
  $("sampleShelfBadge").hidden = !isSample;
  $("resetSampleShelfBtn").hidden = !isSample;
  $("deckSampleNotice").hidden = !isSample;

  const badge = $("dueBadge");
  if (dueCount > 0) {
    badge.textContent = String(dueCount);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function loadSampleShelf() {
  const now = Date.now();
  const day = 86_400_000;
  const sampleHistory = [
    {
      at: new Date(now - 0.1 * day).toISOString(),
      passageId: "hi-idgah",
      title: "ईदगाह (अंश)",
      language: "hi-IN",
      percent: 76,
      grade: "solid",
      recalled: 2,
      partial: 1,
      missed: 0,
      total: 3,
      sample: true
    },
    {
      at: new Date(now - 1 * day).toISOString(),
      passageId: "en-gitanjali-35",
      title: "Gitanjali, Verse 35",
      language: "en-IN",
      percent: 88,
      grade: "strong",
      recalled: 3,
      partial: 1,
      missed: 0,
      total: 4,
      sample: true
    },
    {
      at: new Date(now - 2 * day).toISOString(),
      passageId: "en-meditations-4-3",
      title: "Meditations, Book IV.3 (Excerpt)",
      language: "en-IN",
      percent: 58,
      grade: "solid",
      recalled: 1,
      partial: 1,
      missed: 1,
      total: 3,
      sample: true
    }
  ];

  const sampleDeck = [
    {
      cardId: "en-meditations-4-3:sample_1",
      passageId: "en-meditations-4-3",
      passageTitle: "Meditations, Book IV.3 (Excerpt)",
      passageLanguage: "en-IN",
      point: "Quiet retreat is always available inside your own mind without traveling away.",
      verdict: "missed",
      percent: 18,
      dueAt: new Date(now - 2 * 3600_000).toISOString(),
      intervalDays: 0.25,
      reps: 0,
      ease: 2.3,
      sample: true
    },
    {
      cardId: "hi-idgah:sample_2",
      passageId: "hi-idgah",
      passageTitle: "ईदगाह (अंश)",
      passageLanguage: "hi-IN",
      point: "Hamid chose an iron chimta over toys to protect his grandmother Amina's fingers.",
      verdict: "partial",
      percent: 62,
      dueAt: new Date(now + 1 * day).toISOString(),
      intervalDays: 1,
      reps: 1,
      ease: 2.36,
      sample: true
    },
    {
      cardId: "en-gitanjali-35:sample_3",
      passageId: "en-gitanjali-35",
      passageTitle: "Gitanjali, Verse 35",
      passageLanguage: "en-IN",
      point: "Reason must remain clear instead of disappearing into dead habit.",
      verdict: "recalled",
      percent: 94,
      dueAt: new Date(now + 3 * day).toISOString(),
      intervalDays: 3,
      reps: 2,
      ease: 2.5,
      sample: true
    },
    {
      cardId: "en-gitanjali-35:sample_4",
      passageId: "en-gitanjali-35",
      passageTitle: "Gitanjali, Verse 35",
      passageLanguage: "en-IN",
      point: "Knowledge should stay free and unfragmented by narrow domestic walls.",
      verdict: "recalled",
      percent: 96,
      dueAt: new Date(now + 7 * day).toISOString(),
      intervalDays: 7,
      reps: 3,
      ease: 2.6,
      sample: true
    }
  ];

  saveJson(STORAGE_KEY_HISTORY, sampleHistory);
  saveJson(STORAGE_KEY_DECK, sampleDeck);
  localStorage.setItem(STORAGE_KEY_SAMPLE, "1");
  updateShelfStats();
  renderDeckView();
  showToast("Loaded honestly labeled 3-day sample shelf (1d / 3d / 7d queue).");
}

function clearLocalShelf() {
  localStorage.removeItem(STORAGE_KEY_HISTORY);
  localStorage.removeItem(STORAGE_KEY_DECK);
  localStorage.removeItem(STORAGE_KEY_SAMPLE);
  updateShelfStats();
  renderDeckView();
  showToast("Local reading shelf and recheck queue cleared.");
}

function saveSessionToLocal(result) {
  // Replace sample flag once user logs a real session
  if (localStorage.getItem(STORAGE_KEY_SAMPLE) === "1") {
    localStorage.removeItem(STORAGE_KEY_SAMPLE);
    saveJson(STORAGE_KEY_HISTORY, []);
    saveJson(STORAGE_KEY_DECK, []);
  }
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
  if (hours < 24) return `In ${Math.max(1, hours)}h`;
  const days = Math.round(hours / 24);
  return `In ${days}d`;
}

function renderDeckView() {
  const history = loadJson(STORAGE_KEY_HISTORY, []);
  const deck = loadJson(STORAGE_KEY_DECK, []);
  const now = Date.now();
  const dueCards = deck.filter((c) => new Date(c.dueAt).getTime() <= now);

  $("statStreak").textContent = String(computeStreakDays(history));
  $("statSessions").textContent = String(history.length);
  const avg = history.length > 0
    ? Math.round(history.reduce((s, h) => s + (h.percent || 0), 0) / history.length)
    : 0;
  $("statAvgScore").textContent = `${avg}%`;
  $("statDueCards").textContent = String(dueCards.length);

  const deckList = $("deckList");
  deckList.innerHTML = "";
  if (deck.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "No spaced recall cards yet. Complete one reading session or load the 3-day sample shelf.";
    deckList.append(empty);
  } else {
    const sorted = [...deck].sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
    for (const c of sorted) {
      const card = document.createElement("div");
      card.className = "deck-item";
      const info = document.createElement("div");
      info.style.flex = "1";
      const title = document.createElement("strong");
      title.textContent = c.point;
      const meta = document.createElement("p");
      const tag = c.sample ? "[Sample] " : "";
      meta.textContent = `${tag}${c.passageTitle} | Last: ${c.verdict} (${c.percent}%) | Interval: ${c.intervalDays}d | Next: ${formatDue(c.dueAt)}`;
      info.append(title, meta);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-secondary btn-sm";
      btn.textContent = "Re-check";
      btn.addEventListener("click", () => openLibraryPassage(c.passageId));
      card.append(info, btn);
      deckList.append(card);
    }
  }

  const historyList = $("historyList");
  historyList.innerHTML = "";
  if (history.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "No completed sessions yet.";
    historyList.append(empty);
  } else {
    for (const h of history) {
      const row = document.createElement("div");
      row.className = "deck-item";
      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = h.title;
      const meta = document.createElement("p");
      const tag = h.sample ? "[Sample] " : "";
      meta.textContent = `${tag}${new Date(h.at).toLocaleString()} | ${h.recalled} recalled, ${h.partial} partial, ${h.missed} missed`;
      info.append(title, meta);
      const score = document.createElement("span");
      score.className = `verdict-pill ${h.percent >= 80 ? "recalled" : h.percent >= 50 ? "partial" : "missed"}`;
      score.textContent = `${h.percent}%`;
      row.append(info, score);
      historyList.append(row);
    }
  }
}

// ---------- Eval summary loader ----------
async function loadEvalSummary() {
  const wrap = $("evalSummaryWrap");
  try {
    const res = await fetch("/api/eval");
    const data = await res.json();
    if (!data.ok || !data.eval) {
      wrap.textContent = "Run npm run eval:prism to generate the 24-item benchmark summary.";
      return;
    }
    const e = data.eval;
    wrap.innerHTML = "";
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = `Dataset: ${e.n} labelled items (${(e.languages || []).join(", ")}) run on ${e.ranAt}.`;
    const table = document.createElement("table");
    table.className = "eval-table";
    table.innerHTML = `
      <thead><tr><th>Model</th><th>Accuracy</th><th>Cohen's kappa</th><th>Median latency</th><th>p90 latency</th><th>Parse errors</th></tr></thead>
      <tbody>
        <tr><td><strong>sarvam-prism</strong></td><td>${(e.prism.accuracy * 100).toFixed(1)}%</td><td>${e.prism.kappa}</td><td>${e.prism.medianMs} ms</td><td>${e.prism.p90Ms} ms</td><td>0</td></tr>
        <tr><td>sarvam-105b-conversations (JSON)</td><td>${(e.chat105b.accuracy * 100).toFixed(1)}%</td><td>${e.chat105b.kappa}</td><td>${e.chat105b.medianMs} ms</td><td>${e.chat105b.p90Ms} ms</td><td>${e.chat105b.parseErrors}</td></tr>
      </tbody>
    `;
    wrap.append(p, table);
  } catch {
    wrap.textContent = "Could not load eval summary.";
  }
}

// ---------- Library & Inputs ----------
async function loadBootstrap() {
  try {
    const [langRes, passRes] = await Promise.all([
      fetch("/api/languages").then((r) => r.json()).catch(() => null),
      fetch("/api/passages").then((r) => r.json())
    ]);
    if (langRes?.ok && Array.isArray(langRes.languages) && langRes.languages.length > 0) {
      state.languages = langRes.languages;
    }
    populateLanguageSelects();
    if (passRes?.ok) {
      state.passages = passRes.passages || [];
      renderPassageGrid();
    }
  } catch {
    populateLanguageSelects();
    $("passageGrid").textContent = "Could not load passages. Check that the server is running.";
  }
}

function renderPassageGrid() {
  const grid = $("passageGrid");
  grid.innerHTML = "";
  const list = state.filterLang === "all"
    ? state.passages
    : state.passages.filter((p) => p.language === state.filterLang);

  for (const p of list) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "passage-tile";
    btn.addEventListener("click", () => openLibraryPassage(p.id));

    const top = document.createElement("div");
    const tag1 = document.createElement("span");
    tag1.className = "tag";
    tag1.textContent = p.language.startsWith("hi") ? "हिन्दी" : "English";
    const tag2 = document.createElement("span");
    tag2.className = "tag tag-soft";
    tag2.textContent = p.category;
    top.append(tag1, tag2);

    const h3 = document.createElement("h3");
    h3.textContent = p.title;
    const author = document.createElement("p");
    author.className = "tile-author";
    author.textContent = `${p.author} (${p.year})`;
    const preview = document.createElement("p");
    preview.className = "tile-preview";
    preview.textContent = p.preview;

    const meta = document.createElement("div");
    meta.className = "tile-meta";
    const words = document.createElement("span");
    words.textContent = `${p.wordCount} words | ~${p.readMinutes} min`;
    const cta = document.createElement("strong");
    cta.style.color = "var(--saffron-dark)";
    cta.textContent = "Read ->";
    meta.append(words, cta);

    btn.append(top, h3, author, preview, meta);
    grid.append(btn);
  }
}

async function openLibraryPassage(id) {
  try {
    const res = await fetch(`/api/passages/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Passage not found");
    startSession(data.passage);
  } catch (err) {
    showToast(err.message, true);
  }
}

function startSession(passage) {
  state.currentPassage = passage;
  state.sessionLang = passage.language || "en-IN";
  state.analysis = null;
  state.analysisBase = null;
  state.cardResult = null;
  state.cardResultBase = null;

  $("readLangTag").textContent = getLangLabel(state.sessionLang);
  $("readCategoryTag").textContent = passage.category || "Custom Passage";
  $("readTitle").textContent = passage.title || "Reading Passage";
  $("readAuthor").textContent = passage.author ? `${passage.author}${passage.year ? " (" + passage.year + ")" : ""}` : "Custom input";
  $("readText").textContent = passage.text;
  $("readSource").textContent = passage.source || "Provided by reader for this local session.";

  $("analysisReady").hidden = true;
  $("readAudioWrap").hidden = true;
  $("prepareBtn").disabled = false;
  $("prepareBtn").textContent = "Extract Key Points";
  $("recallTranscript").value = "";
  $("sttMeta").textContent = "";
  $("sessionLangSelect").value = state.sessionLang;
  switchView("read");
}

// ---------- Step 1: Analyze, TTS & Language Switch ----------
async function handlePrepare() {
  if (!state.currentPassage) return;
  const btn = $("prepareBtn");
  btn.disabled = true;
  btn.textContent = "Analyzing with Sarvam 105B...";
  try {
    const data = await apiPost("/api/analyze", {
      text: state.currentPassage.text,
      language: state.currentPassage.language,
      title: state.currentPassage.title
    });
    state.analysisBase = data;
    state.analysis = data;
    state.sessionLang = state.currentPassage.language;
    $("sessionLangSelect").value = state.sessionLang;
    renderAnalysis();
    recordMetric("Key points", data.model || "sarvam-105b-conversations", data.latencyMs || 0, data.cached ? "cache hit" : "live");
    showToast(`Ready: ${data.keyPoints.length} key points extracted (hidden for blind recall).`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Re-extract Key Points";
  }
}

function renderAnalysis() {
  const a = state.analysis;
  if (!a) return;
  $("summaryText").textContent = a.summary;
  $("promptText").textContent = a.recallPrompt;
  $("keyPointCountBadge").textContent = `${a.keyPoints.length} key points hidden until after you speak`;
  $("analyzeLatencyBadge").textContent = a.cached
    ? "Served from local cache"
    : `${a.model || "sarvam-105b"}: ${a.latencyMs || 0} ms`;

  const ktList = $("keytermsList");
  ktList.innerHTML = "";
  const terms = a.keyterms || [];
  if (terms.length > 0) {
    $("keytermsRow").hidden = false;
    for (const t of terms.slice(0, 12)) {
      const span = document.createElement("span");
      span.className = "kt-chip";
      span.textContent = t;
      ktList.append(span);
    }
  } else {
    $("keytermsRow").hidden = true;
  }
  $("analysisReady").hidden = false;
}

async function switchSessionLang(targetLang) {
  if (!state.analysisBase || targetLang === state.sessionLang) return;
  if (targetLang === state.currentPassage.language) {
    state.sessionLang = targetLang;
    state.analysis = state.analysisBase;
    renderAnalysis();
    return;
  }
  try {
    showToast(`Translating summary & prompt to ${getLangLabel(targetLang)} via Mayura v1...`);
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
    recordMetric("Translate", data.model || "mayura:v1", data.latencyMs || 0, `${targetLang} (${data.chunks || 1} chunk)`);
  } catch (err) {
    $("sessionLangSelect").value = state.sessionLang;
    showToast(err.message, true);
  }
}

async function playTts(text, language, playerId, wrapId, metaId, triggerBtn) {
  if (!text) return;
  const orig = triggerBtn.textContent;
  triggerBtn.disabled = true;
  triggerBtn.textContent = "Generating voice...";
  try {
    const data = await apiPost("/api/tts", { text, language });
    const player = $(playerId);
    player.src = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
    $(wrapId).hidden = false;
    if (metaId) {
      $(metaId).textContent = `${data.model} (${data.speaker})${data.cached ? " - cached" : ` - ${data.latencyMs} ms`}`;
    }
    recordMetric("TTS", data.model || "bulbul:v4-flash", data.latencyMs || 0, data.cached ? "cache hit" : data.speaker);
    await player.play().catch(() => {});
  } catch (err) {
    showToast(err.message, true);
  } finally {
    triggerBtn.disabled = false;
    triggerBtn.textContent = orig;
  }
}

// ---------- Step 2: Waveform & Voice Recording ----------
function drawWaveform() {
  const canvas = $("waveformCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const barCount = state.waveHistory.length;
  const gap = 3;
  const barW = (w - gap * (barCount - 1)) / barCount;
  ctx.fillStyle = state.recorder?.recording ? "#E96C2F" : "#D4CFC2";

  for (let i = 0; i < barCount; i++) {
    const amp = Math.max(0.05, state.waveHistory[i]);
    const barH = amp * (h - 14);
    const x = i * (barW + gap);
    const y = (h - barH) / 2;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, 3);
    ctx.fill();
  }
}

async function toggleRecording() {
  const btn = $("recordBtn");
  const label = $("recordBtnLabel");

  if (!state.recorder || !state.recorder.recording) {
    state.recorder = new WavRecorder({
      maxSeconds: 30,
      onLevel: (lvl) => {
        state.waveHistory.shift();
        state.waveHistory.push(lvl);
        drawWaveform();
      },
      onMaxReached: () => {
        if (state.recorder?.recording) toggleRecording();
      }
    });
    try {
      await state.recorder.start();
      state.recordStartedAt = Date.now();
      btn.classList.add("recording");
      btn.setAttribute("aria-pressed", "true");
      label.textContent = "Stop & Transcribe";
      $("recordHint").textContent = "Listening... tap again when you finish explaining.";
      state.recordInterval = setInterval(() => {
        const secs = Math.min(30, Math.floor((Date.now() - state.recordStartedAt) / 1000));
        $("recordTimer").textContent = `00:${String(secs).padStart(2, "0")} / 00:30`;
      }, 250);
    } catch {
      showToast("Microphone permission denied. Click 'Try a Hinglish answer' or type below.", true, 4500);
    }
    return;
  }

  clearInterval(state.recordInterval);
  btn.classList.remove("recording");
  btn.setAttribute("aria-pressed", "false");
  btn.disabled = true;
  label.textContent = "Transcribing (Saaras v4)...";

  try {
    const wavBlob = await state.recorder.stop();
    if (!wavBlob || wavBlob.size < 1000) {
      throw new Error("Recording was too short. Try speaking for at least 2 seconds.");
    }
    const audioBase64 = await blobToBase64(wavBlob);
    const data = await apiPost("/api/transcribe", {
      audioBase64,
      filename: "recall.wav",
      mimeType: "audio/wav",
      keyterms: state.analysisBase?.keyterms || []
    });
    const current = $("recallTranscript").value.trim();
    $("recallTranscript").value = current ? `${current} ${data.transcript}` : data.transcript;
    $("sttMeta").textContent = `Saaras v4 (${data.languageCode || "codemix"}, ${data.keytermsCount} keyterms) - ${data.latencyMs} ms`;
    recordMetric("STT", data.model || "saaras:v4", data.latencyMs || 0, data.languageCode || "codemix");
    showToast("Transcription complete. Review or edit, then check your recall.");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    label.textContent = "Start Speaking";
    $("recordHint").textContent = "Speak again to append, or edit the transcript directly below.";
  }
}

// ---------- Step 3: Score & Recall Mirror ----------
async function handleScore() {
  const transcript = $("recallTranscript").value.trim();
  if (transcript.length < 8) {
    showToast("Please speak or type at least a short sentence about what you remember.", true);
    return;
  }
  const btn = $("scoreBtn");
  btn.disabled = true;
  btn.textContent = "Scoring with Sarvam Prism...";

  try {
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

    state.cardResultBase = { ...data, transcript };
    state.cardResult = { ...data, transcript };
    state.cardLang = state.currentPassage.language;
    $("cardLangSelect").value = state.cardLang;

    saveSessionToLocal(data);
    renderRecallCard();
    recordMetric("Recall score", data.model || "sarvam-prism", data.latencyMs || 0, `${data.summary.overallPercent}% expected`);
    if (data.followUp?.latencyMs) {
      recordMetric("Socratic follow-up", data.followUp.model || "sarvam-105b-conversations", data.followUp.latencyMs, "targeted gap");
    }
    switchView("card");
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Check My Recall (Prism)";
  }
}

function renderRecallMirror(sentenceMap = []) {
  const body = $("recallMirrorBody");
  body.innerHTML = "";
  if (!Array.isArray(sentenceMap) || sentenceMap.length === 0) {
    body.textContent = state.currentPassage?.text || "";
    return;
  }
  for (const s of sentenceMap) {
    const span = document.createElement("span");
    span.className = `mirror-sent ${s.verdict}`;
    span.textContent = s.text + " ";
    span.title = s.verdict === "neutral"
      ? "Background sentence"
      : `${s.verdict.toUpperCase()} (click to view Prism probability bar)`;
    if (s.keyPointIds?.length > 0) {
      span.addEventListener("click", () => {
        const target = document.getElementById(`kp-card-${s.keyPointIds[0]}`);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.classList.add("pulse-focus");
          setTimeout(() => target.classList.remove("pulse-focus"), 1400);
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
  $("cardTitle").textContent = state.currentPassage.title;
  $("cardSubtitle").textContent = state.currentPassage.author || "";

  const gradeLabels = {
    strong: "Strong recall",
    solid: "Solid recall - review the highlighted lines",
    "needs-reread": "Worth a quick reread"
  };
  $("cardGradeTag").textContent = gradeLabels[s.grade] || "Recall Mirror";
  $("scorePercent").textContent = `${s.overallPercent}%`;
  const circle = $("scoreCircle");
  circle.classList.remove("strong", "solid", "needs-reread");
  circle.classList.add(s.grade);

  $("countRecalled").textContent = String(s.recalledCount);
  $("countPartial").textContent = String(s.partialCount);
  $("countMissed").textContent = String(s.missedCount);
  $("cardLatencyMeta").textContent = `sarvam-prism: ${r.latencyMs || 0} ms | ${r.usage?.input_tokens || 0} input tokens | 0 output tokens`;
  $("cardAudioWrap").hidden = true;

  renderRecallMirror(r.sentenceMap);

  if (r.followUp && (r.followUp.followUpQuestion || r.followUp.encouragement)) {
    $("followUpPanel").hidden = false;
    $("followUpEncouragement").textContent = r.followUp.encouragement || "";
    $("followUpQuestion").textContent = r.followUp.followUpQuestion || "";
    $("followUpTip").textContent = r.followUp.rereadTip ? `Tip: ${r.followUp.rereadTip}` : "";
  } else {
    $("followUpPanel").hidden = true;
  }

  const list = $("keypointsResultList");
  list.innerHTML = "";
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
    if (uncertain) {
      const uPill = document.createElement("span");
      uPill.className = "uncertain-pill";
      uPill.textContent = "Uncertain, check this line";
      pills.append(uPill);
    }
    const sched = document.createElement("span");
    sched.className = "hint";
    sched.textContent = item.nextReview ? `Next recheck: ${formatDue(item.nextReview.dueAt)}` : "";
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
    sM.style.width = `${pM}%`;
    const sP = document.createElement("div");
    sP.className = "prob-seg partial";
    sP.style.width = `${pP}%`;
    const sR = document.createElement("div");
    sR.className = "prob-seg recalled";
    sR.style.width = `${pR}%`;
    bar.append(sM, sP, sR);

    const legend = document.createElement("div");
    legend.className = "prob-legend";
    legend.innerHTML = `<span>Missed: ${pM}%</span><span>Partial: ${pP}%</span><span>Recalled: ${pR}%</span><span>Expected: ${Number(ev.score).toFixed(2)} / 2.00</span><span>topProb: ${topProb.toFixed(2)}</span>`;

    card.append(head, point);
    if (item.evidence) card.append(evidence);
    card.append(bar, legend);
    list.append(card);
  }

  $("cardTranscriptText").textContent = r.transcript;
}

async function switchCardLang(targetLang) {
  if (!state.cardResultBase || targetLang === state.cardLang) return;
  if (targetLang === state.currentPassage.language) {
    state.cardLang = targetLang;
    state.cardResult = state.cardResultBase;
    renderRecallCard();
    return;
  }

  try {
    showToast(`Translating recall card to ${getLangLabel(targetLang)} via Mayura v1...`);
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
      items: base.items.map((item, idx) => ({
        ...item,
        point: data.translated[idx] || item.point
      })),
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
    $("cardLangSelect").value = state.cardLang;
    showToast(err.message, true);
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
  status.textContent = `Submitting "${file.name}" to Sarvam Document AI (sarvam-vision-v1)...`;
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
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Document AI polling failed");
      }
      if (data.done) {
        result = data;
        break;
      }
    }
    if (!result) {
      throw new Error("Document AI job timed out. Try a smaller 1 to 2 page scan.");
    }
    const elapsed = Date.now() - startMs;
    $("docExtractedText").value = result.markdown || "";
    $("docMeta").textContent = `Parsed ${result.pagesProcessed || 1} page(s) via ${result.model} in ${elapsed} ms`;
    $("docPreviewWrap").hidden = false;
    status.textContent = "Parse complete. Edit if needed and click Use This Page.";
    recordMetric("Document AI", result.model || "sarvam-vision-v1", elapsed, file.name);
  } catch (err) {
    status.textContent = `Error: ${err.message}`;
    showToast(err.message, true);
  }
}

// ---------- Wire Events ----------
document.addEventListener("DOMContentLoaded", () => {
  if (localStorage.getItem(STORAGE_KEY_THEME) === "dark") {
    document.body.classList.add("theme-dark");
    $("themeToggleBtn").textContent = "Paper";
  }
  loadBootstrap();
  updateShelfStats();
  drawWaveform();

  $("themeToggleBtn").addEventListener("click", () => {
    const dark = document.body.classList.toggle("theme-dark");
    localStorage.setItem(STORAGE_KEY_THEME, dark ? "dark" : "paper");
    $("themeToggleBtn").textContent = dark ? "Paper" : "Night";
  });

  $("navHomeBtn").addEventListener("click", () => switchView("home"));
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchView(tab.dataset.view));
  });

  $("heroStartBtn").addEventListener("click", () => openLibraryPassage("hi-idgah"));
  $("heroSampleShelfBtn").addEventListener("click", loadSampleShelf);
  $("deckSampleBtn").addEventListener("click", loadSampleShelf);
  $("resetSampleShelfBtn").addEventListener("click", clearLocalShelf);
  $("openDeckQuickBtn").addEventListener("click", () => switchView("deck"));

  document.querySelectorAll(".mode-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const mode = tab.dataset.mode;
      document.querySelectorAll(".mode-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".mode-pane").forEach((p) => {
        const match = p.id === `mode-${mode}`;
        p.hidden = !match;
        p.classList.toggle("active", match);
      });
    });
  });

  document.querySelectorAll(".chip[data-lang-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filterLang = chip.dataset.langFilter;
      document.querySelectorAll(".chip[data-lang-filter]").forEach((c) => c.classList.toggle("active", c === chip));
      renderPassageGrid();
    });
  });

  $("pasteText").addEventListener("input", () => {
    $("pasteCharCount").textContent = `${$("pasteText").value.length.toLocaleString()} / 12,000 characters`;
  });

  $("pasteForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("pasteText").value.trim();
    if (text.length < 30) {
      showToast("Paste at least 30 characters to start a recall session.", true);
      return;
    }
    const lang = $("pasteLang").value;
    startSession({
      id: "custom-" + Date.now(),
      title: $("pasteTitle").value.trim() || "Pasted Passage",
      author: "Custom text",
      year: "",
      language: lang,
      category: "Pasted",
      source: "Pasted locally in browser.",
      text
    });
  });

  $("chooseDocBtn").addEventListener("click", () => $("docFileInput").click());
  $("docFileInput").addEventListener("change", (e) => handleDocFile(e.target.files?.[0]));
  const dropZone = $("dropZone");
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag");
    handleDocFile(e.dataTransfer?.files?.[0]);
  });
  $("useDocBtn").addEventListener("click", () => {
    const text = $("docExtractedText").value.trim();
    if (text.length < 30) {
      showToast("Extracted text is too short to start a session.", true);
      return;
    }
    startSession({
      id: "doc-" + Date.now(),
      title: "Scanned Book Page",
      author: "Document AI",
      year: "",
      language: $("docLang").value,
      category: "Uploaded Page",
      source: "Extracted via Sarvam Document AI (sarvam-vision-v1).",
      text
    });
  });

  $("sessionLangSelect").addEventListener("change", (e) => switchSessionLang(e.target.value));
  $("prepareBtn").addEventListener("click", handlePrepare);
  $("playSummaryBtn").addEventListener("click", (e) => {
    playTts(state.analysis?.summary, state.sessionLang, "readAudioPlayer", "readAudioWrap", "readAudioMeta", e.currentTarget);
  });
  $("playPromptBtn").addEventListener("click", (e) => {
    playTts(state.analysis?.recallPrompt, state.sessionLang, "readAudioPlayer", "readAudioWrap", "readAudioMeta", e.currentTarget);
  });
  $("backToHomeBtn").addEventListener("click", () => switchView("home"));
  $("goToRecallBtn").addEventListener("click", () => {
    $("recallTitle").textContent = state.currentPassage?.title || "Explain what you remember";
    $("recallPromptBanner").textContent = state.analysis?.recallPrompt || "";
    switchView("recall");
  });

  $("backToReadBtn").addEventListener("click", () => switchView("read"));
  $("recordBtn").addEventListener("click", toggleRecording);
  $("fillSampleBtn").addEventListener("click", () => {
    const first = state.analysisBase?.keyPoints?.[0]?.point || "the main idea";
    const isHi = state.currentPassage?.language?.startsWith("hi");
    $("recallTranscript").value = isHi
      ? `Mujhe yaad hai ki main baat yeh thi: ${first}. Baaki points abhi fuzzy hain.`
      : `I remember the first main idea: ${first}. Baaki details thoda fuzzy hain abhi.`;
  });
  $("scoreBtn").addEventListener("click", handleScore);

  $("cardLangSelect").addEventListener("change", (e) => switchCardLang(e.target.value));
  $("playFeedbackBtn").addEventListener("click", (e) => {
    const r = state.cardResult;
    if (!r) return;
    const missed = r.items.filter((i) => i.evaluation.verdict !== "recalled");
    const isHi = state.cardLang.startsWith("hi");
    const concise = missed.slice(0, 2).map((m) => m.point).join(". ").slice(0, 240);
    const text = missed.length === 0
      ? (isHi ? "शाबाश! आपने सभी मुख्य बिंदु सही से याद रखे।" : "Great work! You recalled every key point clearly.")
      : (isHi
          ? `ये बिंदु दोबारा देखिए: ${concise}`
          : `Here is what you missed: ${concise}`);
    playTts(text, state.cardLang, "cardAudioPlayer", "cardAudioWrap", "cardAudioMeta", e.currentTarget);
  });
  $("saveShelfBtn").addEventListener("click", () => {
    updateShelfStats();
    showToast("Saved to your local Shelf & 1d/3d/7d recheck queue.");
  });
  $("retryRecallBtn").addEventListener("click", () => {
    $("recallTranscript").value = "";
    switchView("recall");
  });
  $("newPassageBtn").addEventListener("click", () => switchView("home"));
  $("clearHistoryBtn").addEventListener("click", clearLocalShelf);
});
