import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, loadDotEnv } from "./config.mjs";
import { DiskCache } from "./cache.mjs";
import { PASSAGES, getPassageById, listPassageSummaries } from "./passages.mjs";
import { summarizeRecall, verdictToQuality, scheduleNextReview } from "./recall.mjs";
import { SarvamClient, SarvamError, SARVAM_MODELS } from "./sarvam.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

const MIME_TYPES = {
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
  const message = err?.message || "Internal server error";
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
    return JSON.parse(raw);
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
  const body = fs.readFileSync(resolved);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300"
  });
  res.end(body);
}

export function createAppServer({ config = loadConfig(), sarvam, cache } = {}) {
  const client = sarvam || new SarvamClient({ apiKey: config.sarvamApiKey, baseUrl: config.sarvamBaseUrl });
  const diskCache = cache || new DiskCache(config.cacheDir);

  const server = http.createServer(async (req, res) => {
    const method = req.method || "GET";
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    try {
      // Health check
      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, {
          ok: true,
          app: "yaad",
          version: "1.0.0",
          sarvamConfigured: client.configured,
          passages: PASSAGES.length,
          models: SARVAM_MODELS
        });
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

        const cacheKey = { v: 1, text, language, title };
        const cached = diskCache.get("analyze", cacheKey);
        if (cached) {
          sendJson(res, 200, { ok: true, cached: true, ...cached });
          return;
        }

        const result = await client.extractKeyPoints({ text, language, title });
        diskCache.set("analyze", cacheKey, result);
        sendJson(res, 200, { ok: true, cached: false, ...result });
        return;
      }

      // Step 2: Speak summary, prompt, or feedback via Bulbul v4 Flash (cached)
      if (method === "POST" && pathname === "/api/tts") {
        const body = await readJsonBody(req, 64 * 1024);
        const text = String(body.text || "").trim();
        const language = String(body.language || "en-IN").trim();
        const speaker = String(body.speaker || "").trim();
        if (!text) {
          throw new SarvamError("Text is required for speech synthesis", { status: 400, code: "EMPTY_TEXT" });
        }

        const cacheKey = { v: 1, model: SARVAM_MODELS.tts, text: text.slice(0, 1400), language, speaker };
        const cached = diskCache.get("tts", cacheKey);
        if (cached) {
          sendJson(res, 200, { ok: true, cached: true, ...cached });
          return;
        }

        const result = await client.synthesizeSpeech({ text, language, speaker });
        diskCache.set("tts", cacheKey, result);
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

      // Step 4: Score recall point-by-point via Sarvam Prism + optional Socratic follow-up via 105B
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

        const scored = await client.scoreRecall({ text, transcript, keyPoints });
        const summary = summarizeRecall(scored.items);

        // Attach spaced-repetition preview schedule per key point
        const itemsWithSchedule = scored.items.map((item) => {
          const quality = verdictToQuality(item.evaluation.verdict);
          const schedule = scheduleNextReview(item.prevSchedule || {}, quality);
          return { ...item, nextReview: schedule };
        });

        let followUp = null;
        const weakPoints = itemsWithSchedule.filter((item) => item.evaluation.verdict !== "recalled");
        if (includeFollowUp && weakPoints.length > 0) {
          try {
            followUp = await client.generateSocraticFollowUp({
              text,
              transcript,
              missedPoints: weakPoints,
              language
            });
          } catch {
            // Keep Prism scorecard even if optional Socratic follow-up fails
            followUp = null;
          }
        }

        sendJson(res, 200, {
          ok: true,
          model: scored.model,
          latencyMs: scored.latencyMs,
          usage: scored.usage,
          summary,
          items: itemsWithSchedule,
          followUp
        });
        return;
      }

      // Step 5: Translate session text via Mayura v1
      if (method === "POST" && pathname === "/api/translate") {
        const body = await readJsonBody(req, 512 * 1024);
        const sourceLanguage = String(body.sourceLanguage || "en-IN").trim();
        const targetLanguage = String(body.targetLanguage || "hi-IN").trim();

        if (Array.isArray(body.items)) {
          const items = body.items.slice(0, 12).map((t) => String(t || "").trim());
          const start = Date.now();
          const translated = await Promise.all(
            items.map((t) =>
              t
                ? client.translateText({ text: t, sourceLanguage, targetLanguage }).then((r) => r.translatedText)
                : Promise.resolve("")
            )
          );
          sendJson(res, 200, {
            ok: true,
            model: SARVAM_MODELS.translate,
            sourceLanguage,
            targetLanguage,
            translated,
            latencyMs: Date.now() - start
          });
          return;
        }

        const text = String(body.text || "").trim();
        if (!text) {
          throw new SarvamError("Text or items array is required", { status: 400, code: "EMPTY_TEXT" });
        }
        const result = await client.translateText({ text, sourceLanguage, targetLanguage });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // Step 6: Parse uploaded book photo or PDF via Document AI (sarvam-vision-v1)
      if (method === "POST" && pathname === "/api/document/parse") {
        const body = await readJsonBody(req, Math.ceil(config.maxUploadBytes * 1.45));
        const buffer = decodeBase64Payload(body.fileBase64, config.maxUploadBytes, "Document");
        const filename = String(body.filename || "page.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
        const mimeType = String(body.mimeType || "application/pdf");
        const language = String(body.language || "en-IN");

        const result = await client.parseDocument({
          buffer,
          filename,
          mimeType,
          language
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
    console.log(`Yaad listening on http://${config.host}:${config.port} (${mode})`);
  });
}
