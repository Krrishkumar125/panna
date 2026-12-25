import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { SarvamClient, SarvamError, parseJsonObject, SARVAM_MODELS } from "../src/sarvam.mjs";

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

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

test("SarvamClient redacts API key from upstream error messages", async () => {
  const secret = "sk_test_super_secret_12345";
  const client = new SarvamClient({
    apiKey: secret,
    maxRetries: 0,
    fetchImpl: async () => new Response(`Bad key: ${secret}`, { status: 401 })
  });
  await assert.rejects(() => client.translateText({ text: "hi" }), (err) => {
    assert.ok(!err.message.includes(secret));
    assert.ok(err.message.includes("[REDACTED]"));
    return true;
  });
});

test("SarvamClient retries once on HTTP 429", async () => {
  let calls = 0;
  const client = new SarvamClient({
    apiKey: "sk_retry_key_12345",
    maxRetries: 1,
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return new Response("rate limited", { status: 429 });
      return jsonRes({ translated_text: "नमस्ते", source_language_code: "en-IN" });
    }
  });
  const out = await client.translateText({ text: "Hello", sourceLanguage: "en-IN", targetLanguage: "hi-IN" });
  assert.equal(calls, 2);
  assert.equal(out.translatedText, "नमस्ते");
  assert.equal(out.model, SARVAM_MODELS.translate);
});

test("SarvamClient extracts key points, scores recall, synthesizes TTS, transcribes STT", async () => {
  const seenUrls = [];
  const client = new SarvamClient({
    apiKey: "sk_mock_key_99999",
    fetchImpl: async (url, opts) => {
      seenUrls.push(String(url));
      assert.equal(opts.headers["api-subscription-key"], "sk_mock_key_99999");

      if (String(url).endsWith("/v1/chat/completions")) {
        return jsonRes({
          choices: [{
            message: {
              content: JSON.stringify({
                summary: "Tagore imagines a fearless and free nation.",
                recallPrompt: "What kind of world does Tagore hope for?",
                keyterms: ["Tagore", "Gitanjali"],
                keyPoints: [
                  { id: "kp_1", point: "Mind without fear and free knowledge", evidence: "Where the mind is without fear" },
                  { id: "kp_2", point: "Reason not lost in dead habit", evidence: "clear stream of reason" }
                ]
              })
            }
          }],
          usage: { total_tokens: 120 }
        });
      }

      if (String(url).endsWith("/v2/systemone")) {
        return jsonRes({
          answers: {
            kp_1: { score: 1.9, confidence: 0.95, probabilities: { "0": 0.01, "1": 0.04, "2": 0.95 } },
            kp_2: { score: 0.2, confidence: 0.88, probabilities: { "0": 0.85, "1": 0.12, "2": 0.03 } }
          },
          usage: { input_tokens: 90, output_tokens: 0 }
        });
      }

      if (String(url).endsWith("/text-to-speech")) {
        return jsonRes({ audios: [Buffer.from("RIFFwav").toString("base64")], request_id: "req_1" });
      }

      if (String(url).endsWith("/speech-to-text")) {
        return jsonRes({ transcript: "Mind without fear", language_code: "en-IN", language_probability: 0.99 });
      }

      throw new Error("Unexpected URL: " + url);
    }
  });

  const analysis = await client.extractKeyPoints({ text: "Where the mind is without fear..." });
  assert.equal(analysis.keyPoints.length, 2);
  assert.equal(analysis.model, "sarvam-105b-conversations");

  const scored = await client.scoreRecall({
    text: "Where the mind is without fear...",
    transcript: "He talks about a fearless mind.",
    keyPoints: analysis.keyPoints
  });
  assert.equal(scored.items[0].evaluation.verdict, "recalled");
  assert.equal(scored.items[1].evaluation.verdict, "missed");

  const tts = await client.synthesizeSpeech({ text: "Hello reader", language: "en-IN" });
  assert.equal(tts.model, "bulbul:v4-flash");
  assert.equal(tts.mimeType, "audio/wav");

  const stt = await client.transcribeAudio({
    buffer: Buffer.from("fakewav"),
    keyterms: ["Tagore"]
  });
  assert.equal(stt.model, "saaras:v4");
  assert.equal(stt.transcript, "Mind without fear");
  assert.equal(stt.keytermsCount, 1);

  assert.equal(seenUrls.length, 4);
});

test("SarvamClient parseDocument polls async job and extracts markdown ZIP", async () => {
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

  const result = await client.parseDocument({ buffer: Buffer.from("%PDF-1.4"), pollIntervalMs: 1 });
  assert.equal(result.model, "sarvam-vision-v1");
  assert.equal(result.markdown, "## Page 1\n\nSample scanned text.");
});
