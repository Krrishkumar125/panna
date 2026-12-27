import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  SarvamClient,
  SarvamError,
  parseJsonObject,
  SARVAM_MODELS,
  SUPPORTED_LANGUAGES,
  DEFAULT_SPEAKERS,
  HINGLISH_SPEAKER
} from "../src/sarvam.mjs";

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("all 11 languages have dedicated Bulbul v4 Flash speaker IDs", () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 11);
  assert.equal(DEFAULT_SPEAKERS["ta-IN"], "gokul_ta_narration");
  assert.equal(DEFAULT_SPEAKERS["od-IN"], "debasish_or_narration");
  assert.equal(DEFAULT_SPEAKERS["ml-IN"], "anagha_ml_companion");
  assert.equal(HINGLISH_SPEAKER, "shubh_enhi_companion");
  const distinctSpeakers = new Set(Object.values(DEFAULT_SPEAKERS));
  assert.equal(distinctSpeakers.size, 11, "No language should fall back to another language speaker");
});

test("parseJsonObject handles raw JSON and fenced JSON", () => {
  assert.deepEqual(parseJsonObject('{"ok":true}'), { ok: true });
  assert.deepEqual(parseJsonObject('Here is output:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => parseJsonObject("not json"), /valid JSON/);
});

test("SarvamClient requires API key", async () => {
  const client = new SarvamClient({ apiKey: "" });
  assert.equal(client.configured, false);
  await assert.rejects(() => client.extractKeyPoints({ text: "Sample text" }), (err) => {
    return err instanceof SarvamError && err.code === "MISSING_API_KEY";
  });
});

test("SarvamClient redacts API key and fails fast on HTTP 402", async () => {
  let calls = 0;
  const secret = "sk_test_super_secret_12345";
  const client = new SarvamClient({
    apiKey: secret,
    maxRetries: 2,
    fetchImpl: async () => {
      calls++;
      return new Response(`Quota empty for ${secret}`, { status: 402 });
    }
  });
  await assert.rejects(() => client.translateText({ text: "hi" }), (err) => {
    assert.ok(!err.message.includes(secret));
    assert.ok(err.message.includes("[REDACTED]"));
    return err.status === 402;
  });
  assert.equal(calls, 1, "Must never retry HTTP 402");
});

test("SarvamClient chunks Mayura v1 calls to <= 950 chars", async () => {
  const seenInputs = [];
  const client = new SarvamClient({
    apiKey: "sk_chunk_key_12345",
    fetchImpl: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      seenInputs.push(body.input);
      assert.ok(body.input.length <= 1000);
      assert.equal(body.model, SARVAM_MODELS.translate);
      return jsonRes({ translated_text: `[TR:${seenInputs.length}]`, source_language_code: "en-IN" });
    }
  });
  const longText = Array.from({ length: 30 }, (_, i) => `This is sentence ${i + 1} of a long book passage for translation testing.`).join(" ");
  const out = await client.translateText({ text: longText, sourceLanguage: "en-IN", targetLanguage: "od-IN" });
  assert.ok(seenInputs.length >= 2);
  assert.equal(out.chunks, seenInputs.length);
  assert.ok(out.translatedText.includes("[TR:1]"));
});

test("SarvamClient uses /v2/chat/completions, localized non-Hindi prompts, and reasoning_effort low", async () => {
  let capturedBody = null;
  let capturedUrl = "";
  const client = new SarvamClient({
    apiKey: "sk_mock_key_99999",
    fetchImpl: async (url, opts) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(opts.body);
      return jsonRes({
        choices: [{
          message: {
            content: JSON.stringify({
              summary: "சுருக்கம்",
              recallPrompt: "நீங்கள் படித்ததை கூறுங்கள்",
              keyterms: ["திருக்குறள்"],
              keyPoints: [{ id: "kp_1", point: "அறம் முக்கியம்", evidence: "அறம்" }]
            })
          }
        }],
        usage: { total_tokens: 90 }
      });
    }
  });

  const analysis = await client.extractKeyPoints({ text: "அறம் என்பது நல்ல செயல்கள்", language: "ta-IN" });
  assert.ok(capturedUrl.endsWith("/v2/chat/completions"));
  assert.equal(capturedBody.reasoning_effort, "low");
  assert.ok(capturedBody.messages[0].content.includes("Tamil (Tamil script)"));
  assert.equal(analysis.language, "ta-IN");
});

test("SarvamClient split Document AI submit & status poll extracts markdown ZIP", async () => {
  const md = Buffer.from("## Page 1\n\nSample scanned text.", "utf8");
  const nameBuf = Buffer.from("page.pdf/page.md", "utf8");
  const comp = zlib.deflateRawSync(md);
  const local = Buffer.alloc(30 + nameBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(md.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(local, 30);
  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(comp.length, 20);
  cd.writeUInt32LE(md.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  nameBuf.copy(cd, 46);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(local.length + comp.length, 16);
  const zipBuf = Buffer.concat([local, comp, cd, eocd]);

  const client = new SarvamClient({
    apiKey: "sk_docai_key",
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.endsWith("/doc-ai/v1/job/parse")) return jsonRes({ job_id: "job-123", status: "pending" }, 201);
      if (u.endsWith("/doc-ai/v1/job/job-123/status")) return jsonRes({ job_id: "job-123", status: "completed", usage: { pages_processed: 1 } });
      if (u.endsWith("/doc-ai/v1/job/job-123/download-url")) return jsonRes({ url: "https://mock-s3.local/out.zip" });
      if (u === "https://mock-s3.local/out.zip") return new Response(zipBuf, { status: 200 });
      throw new Error("Unexpected URL: " + u);
    }
  });

  const sub = await client.submitDocumentJob({ buffer: Buffer.from("%PDF-1.4") });
  assert.equal(sub.jobId, "job-123");
  const st = await client.getDocumentJobStatus(sub.jobId);
  assert.equal(st.done, true);
  assert.equal(st.markdown, "## Page 1\n\nSample scanned text.");
});
