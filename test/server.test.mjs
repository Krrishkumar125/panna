import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "../src/server.mjs";
import { DiskCache } from "../src/cache.mjs";

function makeMockSarvam() {
  const counts = { analyze: 0, tts: 0, stt: 0, score: 0, followUp: 0, translate: 0, doc: 0 };
  return {
    counts,
    configured: true,
    async extractKeyPoints({ text }) {
      counts.analyze++;
      return {
        model: "sarvam-105b",
        summary: "Summary of: " + text.slice(0, 20),
        recallPrompt: "What did you read?",
        keyterms: ["Tagore"],
        keyPoints: [
          { id: "kp_1", point: "Fearless mind", evidence: "mind is without fear" },
          { id: "kp_2", point: "Free knowledge", evidence: "knowledge is free" }
        ],
        latencyMs: 10
      };
    },
    async synthesizeSpeech({ text, language }) {
      counts.tts++;
      return {
        model: "bulbul:v4-flash",
        speaker: language.startsWith("hi") ? "roopa_hi_narration" : "shubh_en_audiobook",
        language,
        mimeType: "audio/wav",
        audioBase64: Buffer.from("WAV:" + text.slice(0, 5)).toString("base64"),
        latencyMs: 12
      };
    },
    async transcribeAudio({ keyterms }) {
      counts.stt++;
      return {
        model: "saaras:v4",
        transcript: "I remember a fearless mind.",
        languageCode: "en-IN",
        keytermsCount: keyterms.length,
        latencyMs: 15
      };
    },
    async scoreRecall({ keyPoints }) {
      counts.score++;
      return {
        model: "sarvam-prism",
        latencyMs: 18,
        usage: { input_tokens: 80, output_tokens: 0 },
        items: keyPoints.map((kp, i) => ({
          ...kp,
          evaluation: i === 0
            ? { verdict: "recalled", score: 1.9, percent: 95, confidence: 0.94, probabilities: { missed: 0.01, partial: 0.04, recalled: 0.95 } }
            : { verdict: "missed", score: 0.1, percent: 5, confidence: 0.9, probabilities: { missed: 0.92, partial: 0.06, recalled: 0.02 } }
        }))
      };
    },
    async generateSocraticFollowUp() {
      counts.followUp++;
      return {
        model: "sarvam-105b",
        encouragement: "Good catch on the fearless mind.",
        followUpQuestion: "What did the passage say about knowledge?",
        rereadTip: "Re-read line two.",
        latencyMs: 9
      };
    },
    async translateText({ text, targetLanguage }) {
      counts.translate++;
      return {
        model: "mayura:v1",
        translatedText: `[${targetLanguage}] ${text}`,
        latencyMs: 8
      };
    },
    async parseDocument() {
      counts.doc++;
      return {
        model: "sarvam-vision-v1",
        status: "completed",
        markdown: "Parsed page text from Document AI.",
        pagesProcessed: 1,
        latencyMs: 25
      };
    }
  };
}

async function withServer(fn) {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "yaad-test-"));
  const sarvam = makeMockSarvam();
  const server = createAppServer({
    config: { maxUploadBytes: 8 * 1024 * 1024, maxTextChars: 12000, cacheDir: tmpCache, sarvamApiKey: "" },
    sarvam,
    cache: new DiskCache(tmpCache)
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn({ baseUrl, sarvam });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
}

test("server health, static UI, path traversal protection, and passages", async () => {
  await withServer(async ({ baseUrl }) => {
    const h = await fetch(`${baseUrl}/health`);
    assert.equal(h.status, 200);
    const hj = await h.json();
    assert.equal(hj.ok, true);
    assert.equal(hj.passages, 6);

    const ui = await fetch(`${baseUrl}/`);
    assert.equal(ui.status, 200);
    assert.ok((await ui.text()).includes("Yaad"));

    const trav = await fetch(`${baseUrl}/../package.json`);
    assert.ok(trav.status === 403 || trav.status === 404 || (await trav.text()).includes("<!DOCTYPE html>"));

    const list = await (await fetch(`${baseUrl}/api/passages`)).json();
    assert.equal(list.passages.length, 6);

    const one = await fetch(`${baseUrl}/api/passages/en-gitanjali-35`);
    assert.equal(one.status, 200);
    assert.equal((await one.json()).passage.author, "Rabindranath Tagore");

    const missing = await fetch(`${baseUrl}/api/passages/nope`);
    assert.equal(missing.status, 404);
  });
});

test("full end-to-end API flow with disk caching", async () => {
  await withServer(async ({ baseUrl, sarvam }) => {
    const text = "Where the mind is without fear and the head is held high; where knowledge is free.";

    // First analyze hits Sarvam, second hits disk cache
    const a1 = await (await fetch(`${baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: "en-IN", title: "Gitanjali" })
    })).json();
    assert.equal(a1.ok, true);
    assert.equal(a1.cached, false);

    const a2 = await (await fetch(`${baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: "en-IN", title: "Gitanjali" })
    })).json();
    assert.equal(a2.cached, true);
    assert.equal(sarvam.counts.analyze, 1);

    // TTS caches identically
    await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello", language: "en-IN" })
    });
    const t2 = await (await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello", language: "en-IN" })
    })).json();
    assert.equal(t2.cached, true);
    assert.equal(sarvam.counts.tts, 1);

    // STT
    const stt = await (await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audioBase64: Buffer.from("fake").toString("base64"), keyterms: ["Tagore"] })
    })).json();
    assert.equal(stt.ok, true);
    assert.equal(stt.keytermsCount, 1);

    // Recall score + Socratic follow-up + SM-2 schedule
    const score = await (await fetch(`${baseUrl}/api/recall/score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, transcript: stt.transcript, keyPoints: a1.keyPoints, language: "en-IN" })
    })).json();
    assert.equal(score.ok, true);
    assert.equal(score.summary.overallPercent, 50);
    assert.equal(score.summary.recalledCount, 1);
    assert.equal(score.summary.missedCount, 1);
    assert.ok(score.followUp?.followUpQuestion);
    assert.ok(score.items[0].nextReview?.dueAt);

    // Translate items batch
    const tr = await (await fetch(`${baseUrl}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLanguage: "en-IN", targetLanguage: "hi-IN", items: ["One", "Two"] })
    })).json();
    assert.equal(tr.translated.length, 2);
    assert.equal(tr.translated[0], "[hi-IN] One");

    // Document AI
    const doc = await (await fetch(`${baseUrl}/api/document/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileBase64: Buffer.from("%PDF").toString("base64"), filename: "p.pdf" })
    })).json();
    assert.equal(doc.ok, true);
    assert.equal(doc.model, "sarvam-vision-v1");

    // Validation errors
    const shortRes = await fetch(`${baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Too short" })
    });
    assert.equal(shortRes.status, 400);
  });
});
