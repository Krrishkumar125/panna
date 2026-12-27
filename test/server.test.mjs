import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "../src/server.mjs";
import { PASSAGES } from "../src/passages.mjs";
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
    await fn({ baseUrl, sarvam, tmpCache });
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
    assert.equal(a2.cached, false, "user content is never cached");
    assert.equal(sarvam.counts.analyze, 2);

    const classic = () => fetch(baseUrl + "/api/analyze", {
      method: "POST", body: JSON.stringify(PASSAGES[0])
    }).then(r => r.json());
    assert.equal((await classic()).cached, false);
    assert.equal((await classic()).cached, true);
    assert.equal(sarvam.counts.analyze, 3);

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

test("recall score uses the hybrid router and escalates only topProb < 0.65 lines to 105B", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "panna-hybrid-"));
  const calls = { prism: 0, escalate: 0, escalatedIds: [] };
  const sarvam = {
    configured: true,
    async scoreRecallHybrid({ keyPoints }) {
      calls.prism++;
      const items = keyPoints.map((kp, i) => ({
        ...kp,
        evaluation: i === 1
          ? { verdict: "recalled", score: 1.1, percent: 55, topProb: 0.52, uncertain: true, probabilities: { missed: 0.08, partial: 0.4, recalled: 0.52 } }
          : { verdict: "recalled", score: 1.9, percent: 95, topProb: 0.93, uncertain: false, probabilities: { missed: 0.02, partial: 0.05, recalled: 0.93 } }
      }));
      const uncertain = items.filter((it) => it.evaluation.topProb < 0.65);
      if (uncertain.length) {
        calls.escalate++;
        calls.escalatedIds.push(...uncertain.map((it) => it.id));
        for (const it of uncertain) {
          it.gradedBy = "105b-escalated";
          it.evaluation = { ...it.evaluation, prismVerdict: it.evaluation.verdict, verdict: "partial", score: 1, percent: 50 };
        }
      }
      for (const it of items) if (!it.gradedBy) it.gradedBy = "prism";
      return {
        router: "hybrid",
        model: "sarvam-prism",
        escalationModel: uncertain.length ? "sarvam-105b-conversations" : null,
        items,
        escalatedCount: uncertain.length,
        uncertainCount: uncertain.length,
        latencyMs: 30,
        prismLatencyMs: 18,
        escalationLatencyMs: uncertain.length ? 12 : 0,
        usage: { input_tokens: 90, output_tokens: 0 }
      };
    },
    async generateSocraticFollowUp() {
      return { model: "sarvam-105b-conversations", encouragement: "ok", followUpQuestion: "q", rereadTip: "t", latencyMs: 5 };
    }
  };
  const server = createAppServer({
    config: { maxUploadBytes: 8 * 1024 * 1024, maxTextChars: 12000, cacheDir: tmpCache, sarvamApiKey: "", rateLimitPerMin: 30, dailyLiveCallLimit: 300, dailyBudgetInr: 250 },
    sarvam,
    cache: new DiskCache(tmpCache)
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/recall/score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Where the mind is without fear. Where knowledge is free.",
        transcript: "mind without fear, knowledge maybe",
        language: "en-IN",
        keyPoints: [
          { id: "kp_1", point: "Fearless mind", evidence: "mind is without fear" },
          { id: "kp_2", point: "Free knowledge", evidence: "knowledge is free" }
        ]
      })
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.router, "hybrid");
    assert.equal(body.escalatedCount, 1);
    assert.equal(body.escalationThreshold, 0.65);
    assert.deepEqual(calls.escalatedIds, ["kp_2"]);
    assert.equal(body.items[0].gradedBy, "prism");
    assert.equal(body.items[1].gradedBy, "105b-escalated");
    assert.equal(body.items[1].evaluation.verdict, "partial");
    assert.equal(body.items[1].evaluation.prismVerdict, "recalled");
    assert.equal(body.summary.partialCount, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});

test("client hybrid router sends only uncertain lines to sarvam-105b-conversations", async () => {
  const { SarvamClient } = await import("../src/sarvam.mjs");
  const seen = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    seen.push({ url, body });
    if (String(url).includes("/v2/systemone")) {
      return new Response(JSON.stringify({
        answers: {
          kp_1: { score: 1.9, probabilities: { "0": 0.02, "1": 0.05, "2": 0.93 } },
          kp_2: { score: 1.2, probabilities: { "0": 0.08, "1": 0.4, "2": 0.52 } }
        },
        usage: { input_tokens: 80, output_tokens: 0 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: '{"grades":[{"id":"kp_2","verdict":"partial"}]}' } }],
      usage: { prompt_tokens: 120, completion_tokens: 14 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const client = new SarvamClient({ apiKey: "test-key-not-real", fetchImpl, maxRetries: 0 });
  const out = await client.scoreRecallHybrid({
    text: "Passage text.",
    transcript: "Reader text.",
    keyPoints: [
      { id: "kp_1", point: "First point", evidence: "" },
      { id: "kp_2", point: "Second point", evidence: "" }
    ]
  });
  assert.equal(out.router, "hybrid");
  assert.equal(out.escalatedCount, 1);
  assert.equal(out.items[0].gradedBy, "prism");
  assert.equal(out.items[1].gradedBy, "105b-escalated");
  assert.equal(out.items[1].evaluation.verdict, "partial");
  const chatCalls = seen.filter((c) => String(c.url).includes("/v2/chat/completions"));
  assert.equal(chatCalls.length, 1);
  assert.equal(chatCalls[0].body.model, "sarvam-105b-conversations");
  const userMsg = chatCalls[0].body.messages[1].content;
  assert.ok(userMsg.includes("kp_2"));
  assert.ok(!userMsg.includes("kp_1:"));
});

test("a concurrent request cannot spend the last reserved call twice", async () => {
  await withServer(async ({baseUrl, sarvam}) => {
    const call = () => fetch(baseUrl + "/api/tts", { method: "POST", body: JSON.stringify({ text: "Read me" }) });
    const responses = await Promise.all([call(), call()]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200,503]);
    assert.equal(sarvam.counts.tts, 1);
  }, { dailyLiveCallLimit: 1 });
});

test("text, audio and translations from readers do not appear in the disk cache", async () => {
  await withServer(async ({baseUrl, tmpCache}) => {
    const text = "A reader's own long enough text for their personal reading shelf.";
    for (const route of ["tts","translate","analyze"]) {
      const res = await fetch(baseUrl + "/api/" + route, { method: "POST", body: JSON.stringify({ text }) });
      assert.equal(res.status, 200);
    }
    assert.deepEqual(fs.readdirSync(tmpCache), ["daily-usage.json"]);
    assert.ok(!fs.readFileSync(path.join(tmpCache,"daily-usage.json"), "utf8").includes(text));
  });
});

test("readers opening the same classic share a single pending extraction", async () => {
  await withServer(async ({baseUrl, sarvam}) => {
    const extract = sarvam.extractKeyPoints.bind(sarvam);
    let finish;
    const blocked = new Promise(resolve => { finish = resolve; });
    sarvam.extractKeyPoints = async input => { await blocked; return extract(input); };
    const call = () => fetch(baseUrl + "/api/analyze", { method:"POST", body:JSON.stringify(PASSAGES[0]) }).then(r => r.json());
    const pending = [call(), call(), call()];
    // Wait for another round trip before releasing the provider.
    await fetch(baseUrl + "/health");
    finish();
    const responses = await Promise.all(pending);
    assert.ok(responses.every(r => r.ok && r.summary === responses[0].summary));
    assert.equal(sarvam.counts.analyze, 1);
    assert.equal((await call()).cached, true);
  }, {dailyLiveCallLimit: 1});
});

test("a failed shared extraction is released so a reader can retry", async () => {
  await withServer(async ({baseUrl, sarvam}) => {
    const extract = sarvam.extractKeyPoints;
    sarvam.extractKeyPoints = async () => { throw new Error("provider offline"); };
    const call = () => fetch(baseUrl + "/api/analyze", {method:"POST", body:JSON.stringify(PASSAGES[2])});
    assert.ok(!(await call()).ok);
    sarvam.extractKeyPoints = extract;
    assert.ok((await call()).ok);
    assert.equal(sarvam.counts.analyze, 1);
  });
});

test("the second model is budgeted only on uncertain grades and an exhausted budget keeps the Prism result", async () => {
  const { SarvamClient } = await import("../src/sarvam.mjs");
  const client = new SarvamClient({apiKey: "for-local-tests"});
  let top = .9;
  let reservations = 0;
  client.scoreRecall = async ({keyPoints}) => ({
    items:keyPoints.map(k => ({...k,evaluation:{topProb:top, percent:50, verdict:"partial", score:1}}))
  });
  client.gradeRecallWith105b = async () => assert.fail("The optional request exceeded the budget");
  const input = {
    keyPoints:[{id:"kp_1",point:"Mind",evidence:"fearless"}],
    beforeEscalation() { reservations++; throw Object.assign(new Error("limit"), {code:"DAILY_BUDGET_GUARD"}); }
  };
  await client.scoreRecallHybrid(input);
  assert.equal(reservations, 0);
  top = .51;
  const result = await client.scoreRecallHybrid(input);
  assert.equal(reservations, 1);
  assert.equal(result.escalationError, "DAILY_BUDGET_GUARD");
  assert.equal(result.items[0].evaluation.verdict, "partial");
});

test("SEO endpoints: robots.txt, sitemap.xml, canonical metadata, and real 404s", async () => {
  await withServer(async ({ baseUrl }) => {
    const robots = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get("content-type") || "", /^text\/plain/);
    const robotsTxt = await robots.text();
    assert.ok(robotsTxt.includes("Disallow: /api/"));
    assert.ok(robotsTxt.includes("Sitemap: https://panna-nw8u.onrender.com/sitemap.xml"));

    const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get("content-type") || "", /^application\/xml/);
    const sitemapXml = await sitemap.text();
    assert.ok(sitemapXml.includes("<loc>https://panna-nw8u.onrender.com/</loc>"));

    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.ok(html.includes('<link rel="canonical" href="https://panna-nw8u.onrender.com/" />'));
    assert.ok(html.includes('<meta name="robots" content="index, follow, max-image-preview:large" />'));
    assert.ok(html.includes('<meta property="og:url" content="https://panna-nw8u.onrender.com/" />'));
    assert.ok(html.includes('"@type": "WebApplication"'));

    const missing = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("x-robots-tag"), "noindex, nofollow");
  });
});
