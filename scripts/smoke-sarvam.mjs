import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../src/config.mjs";
import { SarvamClient, SUPPORTED_LANGUAGES, HINGLISH_SPEAKER } from "../src/sarvam.mjs";
import { createAppServer } from "../src/server.mjs";
import { DiskCache } from "../src/cache.mjs";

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

const client = new SarvamClient({ apiKey: config.sarvamApiKey });
const evalDir = path.resolve(process.cwd(), "eval");
fs.mkdirSync(evalDir, { recursive: true });

const SAMPLE_LINES = {
  "en-IN": "Read a page today.",
  "hi-IN": "आज एक पन्ना पढ़ें।",
  "bn-IN": "আজ একটি পাতা পড়ুন।",
  "ta-IN": "இன்று ஒரு பக்கம் படியுங்கள்.",
  "te-IN": "ఈరోజు ఒక పేజీ చదవండి.",
  "kn-IN": "ಇಂದು ಒಂದು ಪುಟ ಓದಿ.",
  "ml-IN": "ഇന്ന് ഒരു പേജ് വായിക്കൂ.",
  "mr-IN": "आज एक पान वाचा.",
  "gu-IN": "આજે એક પાનું વાંચો.",
  "pa-IN": "ਅੱਜ ਇੱਕ ਪੰਨਾ ਪੜ੍ਹੋ।",
  "od-IN": "ଆଜି ଗୋଟିଏ ପୃଷ୍ଠା ପଢ଼ନ୍ତୁ।"
};

const results = [];
console.log("=== 12-voice Bulbul v4 Flash smoke check (short phrases) ===");
for (const lang of SUPPORTED_LANGUAGES) {
  const phrase = SAMPLE_LINES[lang.code] || "Read a page.";
  try {
    const tts = await client.synthesizeSpeech({
      text: phrase,
      language: lang.code,
      speaker: lang.speaker
    });
    const wavBytes = Buffer.from(tts.audioBase64, "base64").length;
    results.push({ code: lang.code, name: lang.name, speaker: lang.speaker, ok: true, wavBytes, latencyMs: tts.latencyMs });
    console.log(`OK  ${lang.code.padEnd(6)} ${lang.speaker.padEnd(26)} ${wavBytes} bytes  ${tts.latencyMs}ms`);
  } catch (err) {
    results.push({ code: lang.code, name: lang.name, speaker: lang.speaker, ok: false, error: err.message });
    console.log(`ERR ${lang.code.padEnd(6)} ${lang.speaker.padEnd(26)} ${err.message}`);
  }
}

// Hinglish companion voice
try {
  const tts = await client.synthesizeSpeech({
    text: "Aaj ek page padhte hain.",
    language: "hi-IN",
    speaker: HINGLISH_SPEAKER
  });
  const wavBytes = Buffer.from(tts.audioBase64, "base64").length;
  results.push({ code: "hinglish(hi-IN)", name: "Hinglish", speaker: HINGLISH_SPEAKER, ok: true, wavBytes, latencyMs: tts.latencyMs });
  console.log(`OK  hing   ${HINGLISH_SPEAKER.padEnd(26)} ${wavBytes} bytes  ${tts.latencyMs}ms`);
} catch (err) {
  results.push({ code: "hinglish(hi-IN)", name: "Hinglish", speaker: HINGLISH_SPEAKER, ok: false, error: err.message });
  console.log(`ERR hing   ${HINGLISH_SPEAKER.padEnd(26)} ${err.message}`);
}

// Verify /v2/chat/completions localized Tamil prompt + Mayura Odia translation
console.log("=== /v2/chat/completions + Mayura Odia check ===");
const chatTest = await client.extractKeyPoints({
  text: "कबीर कहते हैं कि कल पर काम मत टालो। बुरा जो देखन मैं चला, बुरा न मिलिया कोय।",
  language: "hi-IN",
  title: "कबीर के दोहे"
});
console.log(`OK  /v2/chat/completions (${chatTest.model}): ${chatTest.keyPoints.length} key points in ${chatTest.latencyMs}ms`);

const trTest = await client.translateText({
  text: "Hamid bought an iron chimta to protect his grandmother.",
  sourceLanguage: "en-IN",
  targetLanguage: "od-IN"
});
console.log(`OK  mayura:v1 en->od-IN: ${trTest.chunks} chunk(s), ${trTest.latencyMs}ms, chars=${trTest.translatedText.length}`);

// Verify server /health & /api/recall/score sentenceMap
const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "panna-smoke-"));
const server = createAppServer({ config: { ...config, cacheDir: tmpCache }, cache: new DiskCache(tmpCache) });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
try {
  const health = await (await fetch(`${base}/health`)).json();
  console.log("OK  /health:", health.app, "languages:", health.languages, "sarvamConfigured:", health.sarvamConfigured);
  const scored = await (await fetch(`${base}/api/recall/score`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "Hamid had three paisa. He bought an iron chimta for his grandmother Amina.",
      transcript: "Hamid bought a chimta for his dadi Amina.",
      keyPoints: chatTest.keyPoints.slice(0, 1).concat([{ id: "kp_extra", point: "Hamid bought an iron chimta for Amina.", evidence: "bought an iron chimta for his grandmother Amina" }]),
      language: "en-IN",
      includeFollowUp: false
    })
  })).json();
  console.log(`OK  /api/recall/score: ${scored.items.length} items, sentenceMap=${scored.sentenceMap.length}, latency=${scored.latencyMs}ms`);
} finally {
  await new Promise((r) => server.close(r));
  fs.rmSync(tmpCache, { recursive: true, force: true });
}

const okCount = results.filter((r) => r.ok).length;
fs.writeFileSync(
  path.join(evalDir, "languages-smoke.json"),
  JSON.stringify({ ranAt: new Date().toISOString(), okCount, total: results.length, voices: results }, null, 2)
);
console.log(`SUMMARY: ${okCount}/${results.length} Bulbul v4 Flash voices passed.`);
