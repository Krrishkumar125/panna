import { extractDocAiMarkdown } from "./zip.mjs";
import { normalizePrismAnswer, extractKeyterms } from "./recall.mjs";

export const SARVAM_MODELS = {
  chat: "sarvam-105b-conversations",
  chatReasoning: "sarvam-105b",
  tts: "bulbul:v4-flash",
  ttsFallback: "bulbul:v3",
  stt: "saaras:v4",
  prism: "sarvam-prism",
  translate: "mayura:v1",
  docAi: "sarvam-vision-v1"
};

export const DEFAULT_SPEAKERS = {
  "hi-IN": "roopa_hi_narration",
  "en-IN": "shubh_en_audiobook",
  "bn-IN": "roopa_bn_conversational",
  "ta-IN": "shubh_en_audiobook",
  "te-IN": "shubh_en_audiobook",
  "kn-IN": "shubh_en_audiobook",
  "ml-IN": "shubh_en_audiobook",
  "mr-IN": "roopa_hi_narration",
  "gu-IN": "roopa_hi_narration",
  "pa-IN": "roopa_hi_narration",
  "od-IN": "roopa_hi_narration"
};

function sanitizeMessage(msg, apiKey) {
  let out = String(msg || "Unknown Sarvam API error");
  if (apiKey && apiKey.length >= 8) {
    out = out.replaceAll(apiKey, "[REDACTED]");
  }
  return out.slice(0, 500);
}

/**
 * Extract JSON object from model text (handles optional markdown fences).
 */
export function parseJsonObject(raw) {
  if (typeof raw !== "string") {
    throw new Error("Expected string response from model");
  }
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Model did not return valid JSON");
  }
}

export class SarvamError extends Error {
  constructor(message, { status = 500, endpoint = "", code = "SARVAM_ERROR" } = {}) {
    super(message);
    this.name = "SarvamError";
    this.status = status;
    this.endpoint = endpoint;
    this.code = code;
  }
}

export class SarvamClient {
  constructor({ apiKey, baseUrl = "https://api.sarvam.ai", fetchImpl = globalThis.fetch, maxRetries = 2 } = {}) {
    this.apiKey = (apiKey || "").trim();
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetch = fetchImpl;
    this.maxRetries = maxRetries;
  }

  get configured() {
    return this.apiKey.length > 0;
  }

  requireKey() {
    if (!this.configured) {
      throw new SarvamError("SARVAM_API_KEY is not configured on the server", {
        status: 503,
        code: "MISSING_API_KEY"
      });
    }
  }

  async request(endpoint, options = {}, { retries = this.maxRetries, timeoutMs = 30000 } = {}) {
    this.requireKey();
    const url = endpoint.startsWith("http") ? endpoint : `${this.baseUrl}${endpoint}`;
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await this.fetch(url, {
          ...options,
          headers: {
            "api-subscription-key": this.apiKey,
            ...(options.headers || {})
          },
          signal: options.signal || AbortSignal.timeout(timeoutMs)
        });

        if (res.status === 429 || res.status === 503 || res.status === 502) {
          if (attempt < retries) {
            const backoff = 350 * Math.pow(2, attempt);
            await new Promise((r) => setTimeout(r, backoff));
            continue;
          }
        }

        if (!res.ok) {
          let detail = "";
          try {
            const text = await res.text();
            detail = sanitizeMessage(text, this.apiKey);
          } catch {
            detail = res.statusText;
          }
          throw new SarvamError(`Sarvam ${endpoint} returned HTTP ${res.status}: ${detail}`, {
            status: res.status,
            endpoint
          });
        }
        return res;
      } catch (err) {
        lastError = err;
        if (err instanceof SarvamError && err.status < 500 && err.status !== 429) {
          throw err;
        }
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
          continue;
        }
      }
    }

    if (lastError instanceof SarvamError) throw lastError;
    throw new SarvamError(sanitizeMessage(lastError?.message || lastError, this.apiKey), {
      status: 502,
      endpoint
    });
  }

  /**
   * Sarvam 105B: extract 3 to 5 key points, summary, open recall prompt, and keyterms.
   */
  async extractKeyPoints({ text, language = "en-IN", title = "" }) {
    const start = Date.now();
    const isHindi = language.startsWith("hi");
    const targetLangName = isHindi ? "Hindi (Devanagari script)" : "English";

    const systemPrompt = [
      "You are Yaad, a calm reading-recall coach.",
      "Read the passage carefully and extract 3 to 5 distinct, concrete key points a reader should remember.",
      "Every key point must include a verbatim supporting quote from the passage.",
      "Write one short open-ended recall prompt that asks the reader to explain the main ideas in their own words without giving the answer away.",
      "Write a short spoken summary (2 to 3 crisp sentences, no markdown, no bullets).",
      "Return ONLY valid JSON with this exact shape:",
      '{"summary":"...","recallPrompt":"...","keyterms":["..."],"keyPoints":[{"id":"kp_1","point":"...","evidence":"..."}]}',
      `Respond in ${targetLangName}. Keep evidence quotes verbatim from the source passage.`
    ].join(" ");

    const userPrompt = (title ? `Title: ${title}\n\n` : "") + `Passage:\n${text}`;

    const res = await this.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: SARVAM_MODELS.chat,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        max_tokens: 1800,
        temperature: 0.2
      })
    }, { timeoutMs: 45000 });

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new SarvamError("Model returned empty content (check token budget)", { status: 502, endpoint: "/v1/chat/completions" });
    const parsed = parseJsonObject(content);

    const rawPoints = Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 5) : [];
    const keyPoints = rawPoints
      .map((kp, idx) => ({
        id: `kp_${idx + 1}`,
        point: String(kp?.point || "").trim(),
        evidence: String(kp?.evidence || "").trim()
      }))
      .filter((kp) => kp.point.length > 0);

    if (keyPoints.length === 0) {
      throw new SarvamError("Sarvam 105B returned no key points", {
        status: 502,
        endpoint: "/v1/chat/completions"
      });
    }

    const modelKeyterms = Array.isArray(parsed.keyterms) ? parsed.keyterms : [];
    const keyterms = extractKeyterms(text, modelKeyterms);

    return {
      model: SARVAM_MODELS.chat,
      summary: String(parsed.summary || "").trim(),
      recallPrompt: String(parsed.recallPrompt || (isHindi ? "आपने अभी जो पढ़ा, उसे अपने शब्दों में बताइए।" : "In your own words, what are the main ideas from this passage?")).trim(),
      keyPoints,
      keyterms,
      usage: data.usage || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Sarvam 105B: generate a short Socratic follow-up question targeting missed or partial points.
   */
  async generateSocraticFollowUp({ text, transcript, missedPoints, language = "en-IN" }) {
    const start = Date.now();
    const isHindi = language.startsWith("hi");
    const targetLangName = isHindi ? "Hindi (Devanagari script)" : "English";

    const list = missedPoints.map((p, i) => `${i + 1}. ${p.point} (${p.evaluation?.verdict || "missed"})`).join("\n");
    const res = await this.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: SARVAM_MODELS.chat,
        messages: [
          {
            role: "system",
            content:
              `You are Yaad, a warm Socratic reading coach. Given the passage, what the reader remembered, and the missed or partial points, write ONE brief encouraging feedback sentence plus ONE focused follow-up question that nudges the reader to recall the gap without quoting the answer word for word. Return ONLY valid JSON: {"encouragement":"...","followUpQuestion":"...","rereadTip":"..."}. Respond in ${targetLangName}.`
          },
          {
            role: "user",
            content: `Passage:\n${text}\n\nReader said:\n${transcript}\n\nPoints needing reinforcement:\n${list}`
          }
        ],
        max_tokens: 900,
        temperature: 0.3
      })
    }, { timeoutMs: 35000 });

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new SarvamError("Model returned empty content (check token budget)", { status: 502, endpoint: "/v1/chat/completions" });
    const parsed = parseJsonObject(content);
    return {
      model: SARVAM_MODELS.chat,
      encouragement: String(parsed.encouragement || "").trim(),
      followUpQuestion: String(parsed.followUpQuestion || "").trim(),
      rereadTip: String(parsed.rereadTip || "").trim(),
      usage: data.usage || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Sarvam Prism (/v2/systemone): calibrated probability score for each key point.
   */
  async scoreRecall({ text, transcript, keyPoints }) {
    const start = Date.now();
    const questions = {};
    for (const kp of keyPoints) {
      questions[kp.id] = {
        type: "score",
        instructions: `Evaluate how accurately the reader recalled this key point from the passage: "${kp.point}". Ignore grammar, accent, or Hinglish phrasing; judge meaning only.`,
        criteria: [
          "missed: the reader did not mention this idea or stated the opposite",
          "partial: the reader mentioned part of the idea or was vague",
          "recalled: the reader clearly captured the core meaning in their own words"
        ]
      };
    }

    const state = `Original passage:\n${text}\n\nReader recall transcript:\n${transcript}`;

    const res = await this.request("/v2/systemone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: SARVAM_MODELS.prism,
        state,
        questions
      })
    }, { timeoutMs: 30000 });

    const data = await res.json();
    const answers = data?.answers || {};
    const items = keyPoints.map((kp) => ({
      ...kp,
      evaluation: normalizePrismAnswer(answers[kp.id])
    }));

    return {
      model: SARVAM_MODELS.prism,
      items,
      usage: data.usage || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Bulbul v4 Flash TTS: returns base64 WAV audio.
   */
  async synthesizeSpeech({ text, language = "en-IN", speaker = "" }) {
    const start = Date.now();
    const clipped = String(text || "").trim().slice(0, 1400);
    if (!clipped) {
      throw new SarvamError("Text is required for speech synthesis", { status: 400, endpoint: "/text-to-speech" });
    }
    const chosenSpeaker = speaker || DEFAULT_SPEAKERS[language] || DEFAULT_SPEAKERS["en-IN"];

    const res = await this.request("/text-to-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: clipped,
        target_language_code: language,
        model: SARVAM_MODELS.tts,
        speaker: chosenSpeaker
      })
    }, { timeoutMs: 30000 });

    const data = await res.json();
    const audioBase64 = data?.audios?.[0];
    if (!audioBase64) {
      throw new SarvamError("Bulbul TTS returned no audio payload", {
        status: 502,
        endpoint: "/text-to-speech"
      });
    }

    return {
      model: SARVAM_MODELS.tts,
      speaker: chosenSpeaker,
      language,
      mimeType: "audio/wav",
      audioBase64,
      requestId: data.request_id || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Saaras v4 STT: codemix transcription with optional keyterms array.
   */
  async transcribeAudio({ buffer, filename = "recall.wav", mimeType = "audio/wav", keyterms = [], mode = "codemix", languageCode = "unknown" }) {
    const start = Date.now();
    if (!buffer || buffer.length === 0) {
      throw new SarvamError("Audio file is empty", { status: 400, endpoint: "/speech-to-text" });
    }

    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mimeType || "audio/wav" }), filename);
    form.append("model", SARVAM_MODELS.stt);
    form.append("mode", mode);
    if (languageCode && languageCode !== "unknown") {
      form.append("language_code", languageCode);
    }
    const cleanKeyterms = Array.isArray(keyterms)
      ? keyterms.map((t) => String(t).trim()).filter((t) => t.length > 0 && t.length <= 64).slice(0, 50)
      : [];
    if (cleanKeyterms.length > 0) {
      form.append("keyterms", JSON.stringify(cleanKeyterms));
    }

    const res = await this.request("/speech-to-text", {
      method: "POST",
      body: form
    }, { timeoutMs: 35000 });

    const data = await res.json();
    return {
      model: SARVAM_MODELS.stt,
      transcript: String(data.transcript || "").trim(),
      languageCode: data.language_code || null,
      languageProbability: data.language_probability ?? null,
      keytermsCount: cleanKeyterms.length,
      requestId: data.request_id || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Mayura v1 Translate: switches session text across Indian languages and English.
   */
  async translateText({ text, sourceLanguage = "en-IN", targetLanguage = "hi-IN" }) {
    const start = Date.now();
    const input = String(text || "").trim().slice(0, 1900);
    if (!input) return { model: SARVAM_MODELS.translate, translatedText: "", latencyMs: 0 };
    if (sourceLanguage === targetLanguage) {
      return {
        model: SARVAM_MODELS.translate,
        translatedText: input,
        sourceLanguage,
        targetLanguage,
        latencyMs: 0
      };
    }

    const res = await this.request("/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input,
        source_language_code: sourceLanguage,
        target_language_code: targetLanguage,
        model: SARVAM_MODELS.translate
      })
    }, { timeoutMs: 20000 });

    const data = await res.json();
    return {
      model: SARVAM_MODELS.translate,
      translatedText: String(data.translated_text || "").trim(),
      sourceLanguage: data.source_language_code || sourceLanguage,
      targetLanguage,
      requestId: data.request_id || null,
      latencyMs: Date.now() - start
    };
  }

  /**
   * Document AI Parse (sarvam-vision-v1): upload PDF or image, poll job status, download & unzip markdown.
   */
  async parseDocument({ buffer, filename = "page.pdf", mimeType = "application/pdf", language = "en-IN", pollIntervalMs = 2500, maxPolls = 18 }) {
    const start = Date.now();
    if (!buffer || buffer.length === 0) {
      throw new SarvamError("Document file is empty", { status: 400, endpoint: "/doc-ai/v1/job/parse" });
    }

    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mimeType }), filename);
    form.append("language", language);
    form.append("output_format", "md");

    const submitRes = await this.request("/doc-ai/v1/job/parse", {
      method: "POST",
      body: form
    }, { timeoutMs: 30000 });

    const submitted = await submitRes.json();
    const jobId = submitted.job_id || submitted.id;
    if (!jobId) {
      throw new SarvamError("Document AI did not return a job_id", {
        status: 502,
        endpoint: "/doc-ai/v1/job/parse"
      });
    }

    const terminal = new Set(["completed", "partially_completed", "failed", "rejected"]);
    let statusBody = submitted;
    for (let i = 0; i < maxPolls; i++) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));
      const stRes = await this.request(`/doc-ai/v1/job/${jobId}/status`, {
        method: "GET"
      }, { timeoutMs: 15000 });
      statusBody = await stRes.json();
      if (terminal.has(statusBody.status)) break;
    }

    if (statusBody.status !== "completed" && statusBody.status !== "partially_completed") {
      throw new SarvamError(`Document AI job ${jobId} ended with status: ${statusBody.status}`, {
        status: 502,
        endpoint: `/doc-ai/v1/job/${jobId}/status`
      });
    }

    const dlRes = await this.request(`/doc-ai/v1/job/${jobId}/download-url`, {
      method: "GET"
    }, { timeoutMs: 15000 });
    const dlBody = await dlRes.json();
    const signedUrl = dlBody.url || dlBody.download_url;
    if (!signedUrl) {
      throw new SarvamError("Document AI did not return a download URL", {
        status: 502,
        endpoint: `/doc-ai/v1/job/${jobId}/download-url`
      });
    }

    const zipRes = await this.fetch(signedUrl, { signal: AbortSignal.timeout(30000) });
    if (!zipRes.ok) {
      throw new SarvamError(`Failed to download Document AI output ZIP (HTTP ${zipRes.status})`, {
        status: 502,
        endpoint: "document-ai-download"
      });
    }
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const extracted = extractDocAiMarkdown(zipBuf);

    return {
      model: SARVAM_MODELS.docAi,
      jobId,
      status: statusBody.status,
      markdown: extracted.markdown,
      files: extracted.files,
      pagesProcessed: statusBody.usage?.pages_processed ?? null,
      latencyMs: Date.now() - start
    };
  }
}
