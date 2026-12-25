import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "../src/server.mjs";
import { DiskCache } from "../src/cache.mjs";

function makeMockSarvam() {
  const counts = { analyze: 0, tts: 0, stt: 0, score: 0, followUp: 0, translate: 0, docSubmit: 0, docStatus: 0 };
  return {
    counts,
    configured: true,
    async extractKeyPoints({ text }) {
      counts.analyze++;
      return {
        model: "sarvam-105b-conversations",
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
            ? { verdict: "recalled", score: 1.9, percent: 95, topProb: 0.95, confidence: 0.95, uncertain: false, probabilities: { missed: 0.01, partial: 0.04, recalled: 0.95 } }
            : { verdict: "missed", score: 0.1, percent: 5, topProb: 0.92, confidence: 0.92, uncertain: false, probabilities: { missed: 0.92, partial: 0.06, recalled: 0.02 } }
        }))
      };
    },
    async generateSocraticFollowUp() {
      counts.followUp++;
      return {
        model: "sarvam-105b-conversations",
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
        chunks: 1,
        latencyMs: 8
      };
    },
    async submitDocumentJob() {
      counts.docSubmit++;
      return { model: "sarvam-vision-v1", jobId: "job_abc123", status: "pending" };
    },
    async getDocumentJobStatus(jobId) {
      counts.docStatus++;
      return { model: "sarvam-vision-v1", jobId, status: "completed", done: true, markdown: "Parsed page.", pagesProcessed: 1 };
    },
    async parseDocument() {
      counts.docSubmit++;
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

async function withServer(fn, extraConfig = {}) {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "panna-test-"));
  const sarvam = makeMockSarvam();
  const server = createAppServer({
    config: {
      maxUploadBytes: 8 * 1024 * 1024,
      maxTextChars: 12000,
      cacheDir: tmpCache,
      sarvamApiKey: "",
      rateLimitPerMin: 30,
      dailyLiveCallLimit: 300,
      dailyBudgetInr: 250,
      ...extraConfig
    },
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

test("server health, static Panna UI, languages endpoint, and passages", async () => {
  await withServer(async ({ baseUrl }) => {
    const h = await fetch(`${baseUrl}/health`);
    assert.equal(h.status, 200);
    const hj = await h.json();
    assert.equal(hj.ok, true);
    assert.equal(hj.app, "panna");
    assert.equal(hj.languages, 11);

    const langs = await (await fetch(`${baseUrl}/api/languages`)).json();
    assert.equal(langs.ok, true);
    assert.equal(langs.languages.length, 11);
    assert.equal(langs.hinglishSpeaker, "shubh_enhi_companion");

    const ui = await fetch(`${baseUrl}/`);
    assert.equal(ui.status, 200);
    const html = await ui.text();
    assert.ok(html.includes("Panna"));
    assert.ok(html.includes("Recall Mirror"));

    const trav = await fetch(`${baseUrl}/../package.json`);
    assert.ok(trav.status === 403 || trav.status === 404 || (await trav.text()).includes("<!DOCTYPE html>"));
  });
});

test("full end-to-end API flow with caching, Recall Mirror sentenceMap, and split Doc AI", async () => {
  await withServer(async ({ baseUrl, sarvam }) => {
    const text = "Where the mind is without fear and the head is held high. Where knowledge is free.";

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

    const score = await (await fetch(`${baseUrl}/api/recall/score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, transcript: "mind without fear", keyPoints: a1.keyPoints, language: "en-IN" })
    })).json();
    assert.equal(score.ok, true);
    assert.ok(Array.isArray(score.sentenceMap));
    assert.equal(score.sentenceMap.length, 2);
    assert.equal(score.sentenceMap[0].verdict, "recalled");
    assert.equal(score.sentenceMap[1].verdict, "missed");

    // Split Document AI endpoints
    const sub = await fetch(`${baseUrl}/api/doc/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileBase64: Buffer.from("%PDF-1.4").toString("base64"), filename: "p.pdf" })
    });
    assert.equal(sub.status, 202);
    const subj = await sub.json();
    assert.equal(subj.jobId, "job_abc123");

    const st = await (await fetch(`${baseUrl}/api/doc/status/${subj.jobId}`)).json();
    assert.equal(st.done, true);
    assert.equal(st.markdown, "Parsed page.");
  });
});

test("per-IP rate limit guard blocks runaway live API calls", async () => {
  await withServer(async ({ baseUrl }) => {
    const r1 = await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "One", language: "en-IN" })
    });
    assert.equal(r1.status, 200);
    const r2 = await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Two", language: "en-IN" })
    });
    assert.equal(r2.status, 429);
  }, { rateLimitPerMin: 1 });
});
