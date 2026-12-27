import http from "node:http";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, loadDotEnv } from "./config.mjs";
import { DiskCache, classicFor } from "./cache.mjs";
import { PASSAGES, getPassageById, listPassageSummaries } from "./passages.mjs";
import { evidenceRuns, summarizeRecall, verdictToQuality, scheduleNextReview, matchSentencesToKeyPoints, applyHybridEscalation, UNCERTAINTY_THRESHOLD } from "./recall.mjs";
import { SarvamClient, SarvamError, SARVAM_MODELS, SUPPORTED_LANGUAGES, HINGLISH_SPEAKER } from "./sarvam.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");
const EVAL_SUMMARY_PATH = path.resolve(__dirname, "../eval/summary.json");
const EVAL_ROWS_PATH = path.resolve(__dirname, "../eval/results-30.json");

const EVAL_LANG_LABELS = {
  hinglish: "Hinglish",
  "en-IN": "English",
  "hi-IN": "Hindi",
  "bn-IN": "Bengali",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "gu-IN": "Gujarati",
  "pa-IN": "Punjabi",
  "od-IN": "Odia"
};

function languageBreakdownFromRows(rows) {
  const order = [];
  const byLang = new Map();
  for (const row of rows) {
    const lang = row.lang;
    if (!byLang.has(lang)) {
      byLang.set(lang, { lang, label: EVAL_LANG_LABELS[lang] || lang, n: 0, prismCorrect: 0, chat105bCorrect: 0, hybridCorrect: 0 });
      order.push(lang);
    }
    const bucket = byLang.get(lang);
    bucket.n += 1;
    if (row.prism === row.gold) bucket.prismCorrect += 1;
    if (row.chat105b === row.gold) bucket.chat105bCorrect += 1;
    if (row.hybrid === row.gold) bucket.hybridCorrect += 1;
  }
  return order.map((lang) => byLang.get(lang));
}


const MIME_TYPES = {
  ".webmanifest": "application/manifest+json",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".woff2": "font/woff2"
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendError(res, err) {
  const status = err instanceof SarvamError ? err.status : 500;
  const message = err instanceof SarvamError ? err.message : "The request could not be completed. Please try again.";
  const code = err instanceof SarvamError ? err.code : "INTERNAL_ERROR";
  sendJson(res, status >= 400 && status < 600 ? status : 500, {
    ok: false,
    error: message,
    code
  });
}

async function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new SarvamError("Request payload too large", { status: 413, code: "PAYLOAD_TOO_LARGE" });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  try {
    const body = JSON.parse(raw);
    if (!body || Array.isArray(body) || typeof body !== "object") throw new Error();
    return body;
  } catch {
    throw new SarvamError("Invalid JSON request body", { status: 400, code: "INVALID_JSON" });
  }
}

function decodeBase64Payload(b64, maxBytes, label = "File") {
  if (typeof b64 !== "string" || !b64.trim()) {
    throw new SarvamError(`${label} data is required`, { status: 400, code: "MISSING_FILE" });
  }
  const stripped = b64.includes(",") ? b64.split(",").pop() : b64;
  const buf = Buffer.from(stripped.trim(), "base64");
  if (buf.length === 0) {
    throw new SarvamError(`${label} is empty`, { status: 400, code: "EMPTY_FILE" });
  }
  if (buf.length > maxBytes) {
    throw new SarvamError(`${label} exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB`, {
      status: 413,
      code: "FILE_TOO_LARGE"
    });
  }
  return buf;
}

function getClientIp(req, trustProxy) {
  if (trustProxy) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim()) {
      return fwd.split(",")[0].trim();
    }
  }
  return req.socket?.remoteAddress || "unknown";
}

function createGuard(config) {
  const hitsByIp = new Map();
  let dayKey = new Date().toISOString().slice(0, 10);
  let dailyLiveCalls = 0;
  let dailyEstimatedInr = 0;

  const ledger = config.cacheDir && path.join(config.cacheDir, "daily-usage.json");
  if (ledger && fs.existsSync(ledger)) {
    const counts = JSON.parse(fs.readFileSync(ledger, "utf8"));
    if (counts.dayKey === dayKey) {
      dailyLiveCalls = counts.dailyLiveCalls;
      dailyEstimatedInr = counts.dailyEstimatedInr;
    }
  }

  const rollover = () => {
    const nowDay = new Date().toISOString().slice(0, 10);
    if (nowDay !== dayKey) {
      dayKey = nowDay;
      dailyLiveCalls = 0;
      dailyEstimatedInr = 0;
      hitsByIp.clear();
    }
  };

  return {
    reserve(ip, estimatedInr = 0, calls = 1) {
      rollover();
      const now = Date.now();
      const windowStart = now - 60_000;
      const list = (hitsByIp.get(ip) || []).filter((t) => t > windowStart);
      if (list.length >= config.rateLimitPerMin) {
        throw new SarvamError("Too many live requests from this connection. Please wait a minute and try again.", {
          status: 429,
          code: "RATE_LIMITED"
        });
      }
      if (dailyLiveCalls + calls > config.dailyLiveCallLimit || dailyEstimatedInr + estimatedInr > config.dailyBudgetInr) {
        throw new SarvamError("Daily demo credit guard reached. Cached samples remain available.", {
          status: 503,
          code: "DAILY_BUDGET_GUARD"
        });
      }
      list.push(now);
      hitsByIp.set(ip, list);
      // Reserve before awaiting the upstream call. Even an interrupted
      // request can be charged. Store aggregate totals only.
      dailyLiveCalls += calls;
      dailyEstimatedInr = Number((dailyEstimatedInr + estimatedInr).toFixed(4));
      if (ledger) {
        fs.mkdirSync(config.cacheDir, { recursive: true });
        fs.writeFileSync(ledger + ".tmp", JSON.stringify({ dayKey, dailyLiveCalls, dailyEstimatedInr }));
        fs.renameSync(ledger + ".tmp", ledger);
      }
    },
    snapshot() {
      rollover();
      return {
        day: dayKey,
        liveCalls: dailyLiveCalls,
        liveCallLimit: config.dailyLiveCallLimit,
        estimatedInr: dailyEstimatedInr,
        dailyBudgetInr: config.dailyBudgetInr
      };
    }
  };
}

// Invalidate the offline shell on any public file change, including CSS-only releases.
// Calculate once on process startup. Private content never participates.
function offlineWorker() {
  const version = createHash("sha256");
  for (const entry of fs.readdirSync(PUBLIC_DIR, { withFileTypes:true }).sort((a,b) => a.name.localeCompare(b.name))) {
    if (entry.isFile()) version.update(entry.name).update(fs.readFileSync(path.join(PUBLIC_DIR, entry.name)));
  }
  const source = fs.readFileSync(path.join(PUBLIC_DIR, "sw.js"), "utf8");
  return Buffer.from(source.replace("panna-shell-revision", version.digest("hex").slice(0, 16)));
}
const workerScript = offlineWorker();

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === "/" ? "/index.html" : reqPath.split("?")[0];
  const resolved = path.resolve(PUBLIC_DIR, "." + path.posix.normalize(cleanPath));
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, "index.html")) {
    sendJson(res, 403, { ok: false, error: "Forbidden" });
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    const fallback = path.join(PUBLIC_DIR, "index.html");
    if (fs.existsSync(fallback) && !cleanPath.startsWith("/api/")) {
      const html = fs.readFileSync(fallback);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": html.length,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer"
      });
      res.end(html);
      return;
    }
    sendJson(res, 404, { ok: false, error: "Not found" });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const body = cleanPath === "/sw.js" ? workerScript : fs.readFileSync(resolved);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-cache"
  });
  res.end(body);
}

export function createAppServer({ config = loadConfig(), sarvam, cache } = {}) {
  const client = sarvam || new SarvamClient({ apiKey: config.sarvamApiKey, baseUrl: config.sarvamBaseUrl });
  const diskCache = cache || new DiskCache(config.cacheDir);
  const guard = createGuard(config);
  // At most one in-flight extraction for each of the six public texts, per process.
  const preparing = new Map();

  const server = http.createServer(async (req, res) => {
    const method = req.method || "GET";
    try {
      const { pathname } = new URL(req.url || "/", "http://127.0.0.1");
      const ip = getClientIp(req, config.trustProxy);
      res.setHeader("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
      res.setHeader("Referrer-Policy", "no-referrer");
      // Health check (aggregate counters only, no PII)
      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, {
          ok: true,
          app: "panna",
          version: "1.1.0",
          sarvamConfigured: client.configured,
          passages: PASSAGES.length,
          languages: SUPPORTED_LANGUAGES.length,
          models: SARVAM_MODELS,
          budgetGuard: guard.snapshot()
        });
        return;
      }

      // Supported languages metadata (10 Indian + English + Hinglish voice)
      if (method === "GET" && pathname === "/api/languages") {
        sendJson(res, 200, {
          ok: true,
          languages: SUPPORTED_LANGUAGES,
          hinglishSpeaker: HINGLISH_SPEAKER
        });
        return;
      }

      // Eval summary if committed in eval/summary.json
      if (method === "GET" && pathname === "/api/eval") {
        if (!fs.existsSync(EVAL_SUMMARY_PATH)) {
          sendJson(res, 404, { ok: false, error: "Eval summary not generated yet" });
          return;
        }
        const summary = JSON.parse(fs.readFileSync(EVAL_SUMMARY_PATH, "utf8"));
        let languageBreakdown = [];
        if (fs.existsSync(EVAL_ROWS_PATH)) {
          const stored = JSON.parse(fs.readFileSync(EVAL_ROWS_PATH, "utf8"));
          const rows = Array.isArray(stored.rows) ? stored.rows : [];
          languageBreakdown = languageBreakdownFromRows(rows);
        }
        sendJson(res, 200, { ok: true, eval: { ...summary, languageBreakdown } });
        return;
      }

      // Built-in public-domain passages
      if (method === "GET" && pathname === "/api/passages") {
        sendJson(res, 200, { ok: true, passages: listPassageSummaries() });
        return;
      }

      if (method === "GET" && pathname.startsWith("/api/passages/")) {
        const id = decodeURIComponent(pathname.slice("/api/passages/".length));
        const passage = getPassageById(id);
        if (!passage) {
          sendJson(res, 404, { ok: false, error: "Passage not found" });
          return;
        }
        sendJson(res, 200, { ok: true, passage });
        return;
      }

      // Step 1: Analyze passage with Sarvam 105B (cached by content hash)
      if (method === "POST" && pathname === "/api/analyze") {
        const body = await readJsonBody(req, 512 * 1024);
        const text = String(body.text || "").trim();
        const language = String(body.language || "en-IN").trim();
        const title = String(body.title || "").trim().slice(0, 120);
        if (text.length < 30) {
          throw new SarvamError("Please enter at least 30 characters of passage text", {
            status: 400,
            code: "TEXT_TOO_SHORT"
          });
        }
        if (text.length > config.maxTextChars) {
          throw new SarvamError(`Passage exceeds ${config.maxTextChars} character limit`, {
            status: 400,
            code: "TEXT_TOO_LONG"
          });
        }

        const cacheKey = { text, language, title };
        const cached = diskCache.get("analyze", cacheKey);
        if (cached) {
          sendJson(res, 200, { ok: true, cached: true, ...cached });
          return;
        }

        const id = classicFor(cacheKey)?.id;
        const pending = id && preparing.get(id);
        if (pending) {
          sendJson(res, 200, { ok: true, cached: false, shared: true, ...await pending });
          return;
        }
        guard.reserve(ip, 0.03);
        const extraction = client.extractKeyPoints({ text, language, title });
        if (id) preparing.set(id, extraction);
        try {
          const result = await extraction;
          if (id) diskCache.set("analyze", cacheKey, result);
          sendJson(res, 200, { ok: true, cached: false, ...result });
        } finally {
          if (id) preparing.delete(id);
        }
        return;
      }

      // Step 2: Speak summary, prompt, or missed-point feedback via Bulbul v4 Flash
      if (method === "POST" && pathname === "/api/tts") {
        const body = await readJsonBody(req, 64 * 1024);
        const text = String(body.text || "").trim();
        const language = String(body.language || "en-IN").trim();
        const speaker = String(body.speaker || "").trim();
        if (!text) {
          throw new SarvamError("Text is required for speech synthesis", { status: 400, code: "EMPTY_TEXT" });
        }

        const clipped = text.slice(0, 1400);
        guard.reserve(ip, clipped.length * 0.002);
        const result = await client.synthesizeSpeech({ text: clipped, language, speaker });
        sendJson(res, 200, { ok: true, cached: false, ...result });
        return;
      }

      // Step 3: Transcribe spoken recall via Saaras v4 (codemix + keyterms)
      if (method === "POST" && pathname === "/api/transcribe") {
        const body = await readJsonBody(req, Math.ceil(config.maxUploadBytes * 1.45));
        const buffer = decodeBase64Payload(body.audioBase64, config.maxUploadBytes, "Audio");
        const filename = String(body.filename || "recall.wav").replace(/[^a-zA-Z0-9._-]/g, "_");
        const mimeType = String(body.mimeType || "audio/wav");
        const keyterms = Array.isArray(body.keyterms) ? body.keyterms : [];
        const languageCode = String(body.languageCode || "unknown");

        if (languageCode !== "unknown" && !SUPPORTED_LANGUAGES.some(l => l.code === languageCode)) {
          throw new SarvamError("Unsupported speech language.", { status: 400 });
        }
        guard.reserve(ip, 0.25);
        const result = await client.transcribeAudio({
          buffer,
          filename,
          mimeType,
          keyterms,
          mode: "codemix",
          languageCode
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // Step 4: Score recall via Sarvam Prism + Recall Mirror sentence map + optional Socratic follow-up
      if (method === "POST" && pathname === "/api/recall/score") {
        const body = await readJsonBody(req, 512 * 1024);
        const text = String(body.text || "").trim();
        const transcript = String(body.transcript || "").trim();
        const language = String(body.language || "en-IN").trim();
        const keyPoints = Array.isArray(body.keyPoints) ? body.keyPoints : [];
        const includeFollowUp = body.includeFollowUp !== false;

        if (!text || !transcript) {
          throw new SarvamError("Both passage text and reader recall are required", {
            status: 400,
            code: "MISSING_INPUT"
          });
        }
        if (keyPoints.length === 0) {
          throw new SarvamError("At least one key point is required for scoring", {
            status: 400,
            code: "MISSING_KEYPOINTS"
          });
        }

        if (text.length > config.maxTextChars || transcript.length > 4000 || keyPoints.length > 5 ||
            keyPoints.some(kp => !/^kp_[1-5]$/.test(kp?.id) || typeof kp.point !== "string" ||
              !kp.point.trim() || kp.point.length > 1000 || typeof kp.evidence !== "string" ||
              !kp.evidence.trim() || kp.evidence.length > 2000 || !text.includes(kp.evidence)) ||
            new Set(keyPoints.map(k => k.id)).size !== keyPoints.length) {
          throw new SarvamError("Use 1 to 5 distinct ideas with quotes from this page. Try preparing the page again.", { status: 400 });
        }
        // Reserve the second call only when an uncertain grade actually needs it.
        guard.reserve(ip, 0.02);
        // System-1 + System-2 hybrid: Prism grades all lines; only topProb < 0.65 lines go to 105B.
        let scored;
        if (typeof client.scoreRecallHybrid === "function") {
          scored = await client.scoreRecallHybrid({
            text, transcript, keyPoints, beforeEscalation: () => guard.reserve(ip, 0.02)
          });
        } else {
          const prismOnly = await client.scoreRecall({ text, transcript, keyPoints });
          const merged = applyHybridEscalation(prismOnly.items, {});
          scored = {
            ...prismOnly,
            router: merged.router,
            items: merged.items,
            escalatedCount: 0,
            uncertainCount: prismOnly.items.filter((it) => it.evaluation?.uncertain).length,
            escalationModel: null,
            escalationError: null,
            prismLatencyMs: prismOnly.latencyMs,
            escalationLatencyMs: 0
          };
        }
        const summary = summarizeRecall(scored.items);

        // Attach spaced-repetition preview schedule per key point
        const itemsWithSchedule = scored.items.map((item) => {
          const quality = verdictToQuality(item.evaluation.verdict);
          const prev = item.prevSchedule;
          const valid = Number.isInteger(prev?.reps) && prev.reps >= 0 &&
            Number.isFinite(prev.intervalDays) && prev.intervalDays >= 0 && prev.intervalDays <= 3650 &&
            Number.isFinite(prev.ease) && prev.ease >= 1 && prev.ease <= 10;
          const schedule = scheduleNextReview(valid ? prev : {}, quality);
          return { ...item, nextReview: schedule };
        });

        // Build Recall Mirror sentence highlights against source passage
        const sentenceMap = matchSentencesToKeyPoints(text, itemsWithSchedule);

        let followUp = null;
        const weakPoints = itemsWithSchedule.filter((item) => item.evaluation.verdict !== "recalled");
        if (includeFollowUp && weakPoints.length > 0) {
          try {
            guard.reserve(ip, 0.02);
            followUp = await client.generateSocraticFollowUp({
              text,
              transcript,
              missedPoints: weakPoints,
              language
            });
          } catch {
            followUp = null;
          }
        }

        sendJson(res, 200, {
          ok: true,
          router: scored.router || "hybrid",
          model: scored.model,
          escalationModel: scored.escalationModel || null,
          escalatedCount: scored.escalatedCount || 0,
          uncertainCount: scored.uncertainCount ?? summary.uncertainCount,
          escalationThreshold: UNCERTAINTY_THRESHOLD,
          escalationError: scored.escalationError || null,
          latencyMs: scored.latencyMs,
          prismLatencyMs: scored.prismLatencyMs ?? scored.latencyMs,
          escalationLatencyMs: scored.escalationLatencyMs || 0,
          usage: scored.usage,
          escalationUsage: scored.escalationUsage || null,
          summary,
          items: itemsWithSchedule,
          sentenceMap,
          highlights: evidenceRuns(text, itemsWithSchedule),
          followUp
        });
        return;
      }

      // Step 5: Translate key points/prompts/feedback via Mayura v1 (chunked <= 950 chars per call)
      if (method === "POST" && pathname === "/api/translate") {
        const body = await readJsonBody(req, 256 * 1024);
        const sourceLanguage = String(body.sourceLanguage || "en-IN");
        const targetLanguage = String(body.targetLanguage || "hi-IN");

        if (Array.isArray(body.items)) {
          const items = body.items.slice(0, 10).map((t) => String(t || "").trim());
          const joined = items.join("\n|||\n");
          if (body.items.length > 10 || joined.length > 3000) {
            throw new SarvamError("Translation exceeds 10 items or 3000 characters.", { status: 400 });
          }
          if (joined.replace(/\n\|\|\|\n/g, "").trim() === "") {
            sendJson(res, 200, {
              ok: true,
              model: SARVAM_MODELS.translate,
              translated: items.map(() => ""),
              chunks: 0,
              latencyMs: 0
            });
            return;
          }

          guard.reserve(ip, joined.length * 0.002, Math.ceil(joined.length / 950));
          const result = await client.translateText({
            text: joined,
            sourceLanguage,
            targetLanguage
          });
          let translated = result.translatedText.split(/\s*\|\|\|\s*/);
          // If separator altered by translation model, translate individually so items align cleanly
          if (translated.length !== items.length) {
            translated = [];
            for (const item of items) {
              if (!item) {
                translated.push("");
              } else {
                guard.reserve(ip, item.length * 0.002, Math.ceil(item.length / 950));
                const one = await client.translateText({ text: item, sourceLanguage, targetLanguage });
                translated.push(one.translatedText);
              }
            }
          }
          const payload = {
            model: result.model,
            sourceLanguage,
            targetLanguage,
            chunks: result.chunks,
            latencyMs: result.latencyMs,
            translated
          };
          sendJson(res, 200, { ok: true, cached: false, ...payload });
          return;
        }

        const text = String(body.text || "").trim();
        if (!text) {
          throw new SarvamError("Text or items array is required", { status: 400, code: "EMPTY_TEXT" });
        }
        if (text.length > 3000) throw new SarvamError("Translation exceeds 3000 characters.", { status: 400 });
        guard.reserve(ip, text.length * 0.002, Math.ceil(text.length / 950));
        const result = await client.translateText({ text, sourceLanguage, targetLanguage });
        sendJson(res, 200, { ok: true, cached: false, ...result });
        return;
      }

      // Step 6a: Split serverless-safe Document AI submit
      if (method === "POST" && pathname === "/api/doc/submit") {
        const body = await readJsonBody(req, Math.ceil(config.maxUploadBytes * 1.45));
        const buffer = decodeBase64Payload(body.fileBase64, config.maxUploadBytes, "Document");
        const filename = String(body.filename || "page.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
        const mimeType = String(body.mimeType || "application/pdf");
        const language = String(body.language || "en-IN");

        if (!["image/jpeg", "image/png", "application/pdf"].includes(mimeType)) {
          throw new SarvamError("Choose a PNG, JPG or PDF.", { status: 400 });
        }
        guard.reserve(ip, 0.5);
        const result = await client.submitDocumentJob({ buffer, filename, mimeType, language });
        sendJson(res, 202, { ok: true, ...result });
        return;
      }

      // Step 6b: Split serverless-safe Document AI status poll
      if (method === "GET" && pathname.startsWith("/api/doc/status/")) {
        const jobId = decodeURIComponent(pathname.slice("/api/doc/status/".length));
        guard.reserve(ip);
        const result = await client.getDocumentJobStatus(jobId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // Step 6c: Combined convenience endpoint (polls >= 5s)
      if (method === "POST" && pathname === "/api/document/parse") {
        const body = await readJsonBody(req, Math.ceil(config.maxUploadBytes * 1.45));
        const buffer = decodeBase64Payload(body.fileBase64, config.maxUploadBytes, "Document");
        const filename = String(body.filename || "page.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
        const mimeType = String(body.mimeType || "application/pdf");
        const language = String(body.language || "en-IN");

        if (!["image/jpeg", "image/png", "application/pdf"].includes(mimeType)) {
          throw new SarvamError("Choose a PNG, JPG or PDF.", { status: 400 });
        }
        guard.reserve(ip, 0.5);
        const result = await client.parseDocument({
          buffer,
          filename,
          mimeType,
          language,
          pollIntervalMs: 5000
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { ok: false, error: "API route not found" });
        return;
      }

      if (method === "GET" || method === "HEAD") {
        serveStatic(pathname, res);
        return;
      }

      sendJson(res, 405, { ok: false, error: "Method not allowed" });
    } catch (err) {
      sendError(res, err);
    }
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadDotEnv();
  const config = loadConfig();
  const server = createAppServer({ config });
  server.listen(config.port, config.host, () => {
    const mode = config.sarvamApiKey ? "live Sarvam API" : "no API key set";
    console.log(`Panna listening on http://${config.host}:${config.port} (${mode})`);
  });
}
