import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { createAppServer } from "../src/server.mjs";
import { DiskCache } from "../src/cache.mjs";
import { getPassageById } from "../src/passages.mjs";

loadDotEnv();
const envWithFallback = { ...process.env };
if (!envWithFallback.SARVAM_API_KEY && !envWithFallback.SARVAM_API_KEY_FILE && fs.existsSync("/tmp/sarvam_api_key.txt")) {
  envWithFallback.SARVAM_API_KEY_FILE = "/tmp/sarvam_api_key.txt";
}
const config = loadConfig(envWithFallback);
if (!config.sarvamApiKey) {
  console.error("Missing SARVAM_API_KEY or SARVAM_API_KEY_FILE.");
  process.exit(1);
}

const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "yaad-smoke-"));
const server = createAppServer({ config: { ...config, cacheDir: tmpCache }, cache: new DiskCache(tmpCache) });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

async function post(p, body) {
  const r = await fetch(base + p, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const j = await r.json();
  if (!r.ok || !j.ok) {
    throw new Error(`${p} failed (HTTP ${r.status}): ${j.error}`);
  }
  return j;
}

try {
  const health = await (await fetch(base + "/health")).json();
  console.log("[1/7] /health:", health.ok, "sarvamConfigured:", health.sarvamConfigured, "passages:", health.passages);

  const uiRes = await fetch(base + "/");
  console.log("[2/7] GET /:", uiRes.status, "bytes:", (await uiRes.text()).length);

  // Use Idgah (Hindi classic) to test bilingual + voice round-trip
  const passage = getPassageById("hi-idgah");
  const analysis = await post("/api/analyze", {
    text: passage.text,
    language: passage.language,
    title: passage.title
  });
  console.log(`[3/7] /api/analyze (${analysis.model}):`, analysis.keyPoints.length, "keyPoints,", analysis.keyterms.length, "keyterms,", analysis.latencyMs, "ms");

  const tts = await post("/api/tts", {
    text: "हामिद ने मेले में खिलौनों के बजाय दादी के लिए लोहे का चिमटा खरीदा।",
    language: "hi-IN"
  });
  console.log(`[4/7] /api/tts (${tts.model}, ${tts.speaker}):`, "audio_b64_len:", tts.audioBase64.length, tts.latencyMs, "ms");

  const stt = await post("/api/transcribe", {
    audioBase64: tts.audioBase64,
    filename: "smoke.wav",
    mimeType: "audio/wav",
    keyterms: analysis.keyterms
  });
  console.log(`[5/7] /api/transcribe (${stt.model}):`, JSON.stringify(stt.transcript), "lang:", stt.languageCode, stt.latencyMs, "ms");

  const scored = await post("/api/recall/score", {
    text: passage.text,
    transcript: stt.transcript,
    keyPoints: analysis.keyPoints,
    language: passage.language,
    includeFollowUp: true
  });
  console.log(`[6/7] /api/recall/score (${scored.model}):`, "overall:", scored.summary.overallPercent + "%",
    `(R:${scored.summary.recalledCount}/P:${scored.summary.partialCount}/M:${scored.summary.missedCount})`,
    scored.latencyMs, "ms, followUp:", Boolean(scored.followUp?.followUpQuestion));

  const tr = await post("/api/translate", {
    text: analysis.recallPrompt,
    sourceLanguage: "hi-IN",
    targetLanguage: "en-IN"
  });
  console.log(`[7/7] /api/translate (${tr.model}):`, JSON.stringify(tr.translatedText.slice(0, 120)), tr.latencyMs, "ms");

  console.log("SMOKE PASS: All live Sarvam endpoints wired through Yaad HTTP server succeeded.");
} finally {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpCache, { recursive: true, force: true });
}
